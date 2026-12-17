import { createClient } from "@supabase/supabase-js";
import * as webPush from "web-push";
import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { decideNotifications, todayInSaoPaulo } from "@/lib/deadlines";

async function runNotifications(request: Request) {
  if (!process.env.CRON_SECRET && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 503 });
  }
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!url || !serviceKey || !publicKey || !privateKey || !subject) {
    return NextResponse.json({ error: "Configuração de notificações incompleta." }, { status: 503 });
  }

  const supabase = createClient(url, serviceKey);
  webPush.setVapidDetails(subject, publicKey, privateKey);
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { error: staleError } = await supabase.from("notification_log").delete()
    .eq("channel", "push")
    .eq("result", "processing")
    .lt("sent_at", staleBefore);
  if (staleError) {
    return NextResponse.json({ error: "Não foi possível recuperar notificações interrompidas." }, { status: 500 });
  }

  const [
    { data: deadlines, error: deadlinesError },
    { data: sent, error: sentError },
    { data: users, error: usersError },
  ] = await Promise.all([
    supabase.from("deadlines")
      .select("id,due_date,status,snoozed_until,own_milestones,created_at,vehicle:vehicles(user_id),type:document_types(default_milestones)")
      .eq("status", "ativo"),
    supabase.from("notification_log").select("deadline_id,due_date,milestone,sent_at"),
    supabase.from("users").select("id,timezone,global_milestones"),
  ]);

  const queryError = deadlinesError ?? sentError ?? usersError;
  if (queryError) {
    return NextResponse.json({ error: "Não foi possível consultar os prazos." }, { status: 500 });
  }

  const userSettings = new Map((users ?? []).map((user) => [user.id, user]));
  const pending = new Map<string, { deadlineId: string; dueDate: string; milestone: number }[]>();

  for (const deadline of deadlines ?? []) {
    if (!deadline.due_date) continue;
    const vehicle = Array.isArray(deadline.vehicle) ? deadline.vehicle[0] : deadline.vehicle;
    const type = Array.isArray(deadline.type) ? deadline.type[0] : deadline.type;
    const userId = vehicle?.user_id;
    if (!userId) continue;
    const preferences = userSettings.get(userId);
    if (!preferences) continue;

    const timeZone = preferences.timezone || "America/Sao_Paulo";
    const milestones = deadline.own_milestones?.length
      ? deadline.own_milestones
      : type?.default_milestones?.length
        ? type.default_milestones
        : preferences.global_milestones;
    const decisions = decideNotifications([{
      id: deadline.id,
      dueDate: deadline.due_date,
      milestones: milestones?.length ? milestones : [30, 15, 7, 1, 0],
      snoozedUntil: deadline.snoozed_until,
      createdAt: deadline.created_at,
      status: deadline.status,
    }], todayInSaoPaulo(new Date(), timeZone), (sent ?? []).map((item) => ({
      deadlineId: item.deadline_id,
      dueDate: item.due_date,
      milestone: item.milestone,
      sentAt: item.sent_at,
    })), timeZone);

    if (decisions.length) {
      pending.set(userId, [...(pending.get(userId) ?? []), ...decisions]);
    }
  }

  let successfulNotifications = 0;
  const failures: string[] = [];

  for (const [userId, items] of pending) {
    const { data: subscriptions, error: subscriptionsError } = await supabase
      .from("push_subscriptions")
      .select("id,endpoint,p256dh,auth")
      .eq("user_id", userId)
      .eq("active", true);

    if (subscriptionsError) {
      failures.push(`subscriptions:${userId}`);
      continue;
    }
    if (!subscriptions?.length) {
      failures.push(`no-active-subscription:${userId}`);
      continue;
    }

    const claimed: typeof items = [];
    for (const item of items) {
      const { error } = await supabase.from("notification_log").insert({
        deadline_id: item.deadlineId,
        due_date: item.dueDate,
        milestone: item.milestone,
        channel: "push",
        result: "processing",
      });

      if (error?.code === "23505") continue;
      if (error) {
        failures.push(`log:${item.deadlineId}`);
        continue;
      }
      claimed.push(item);
    }
    if (!claimed.length) continue;

    const title = claimed.length === 1 ? "Prazo próximo" : `${claimed.length} pendências hoje`;
    const body = claimed.length === 1
      ? "Um documento do seu veículo precisa de atenção."
      : "Você tem prazos importantes para verificar.";
    const targetUrl = claimed.length === 1 ? `/?deadline=${claimed[0].deadlineId}` : "/";
    let delivered = false;

    for (const subscription of subscriptions) {
      try {
        await webPush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        }, JSON.stringify({ title, body, url: targetUrl }));
        delivered = true;
        await supabase.from("push_subscriptions")
          .update({ last_success_at: new Date().toISOString() })
          .eq("id", subscription.id);
      } catch (error) {
        const statusCode = typeof error === "object" && error && "statusCode" in error
          ? Number(error.statusCode)
          : 0;
        if (statusCode === 404 || statusCode === 410) {
          await supabase.from("push_subscriptions").update({ active: false }).eq("id", subscription.id);
        }
      }
    }

    if (delivered) {
      successfulNotifications += 1;
      for (const item of claimed) {
        const { error } = await supabase.from("notification_log").update({
          sent_at: new Date().toISOString(),
          result: "sent",
        }).eq("deadline_id", item.deadlineId)
          .eq("due_date", item.dueDate)
          .eq("milestone", item.milestone)
          .eq("channel", "push");
        if (error) failures.push(`log-update:${item.deadlineId}`);
      }
    } else {
      const { error } = await supabase.from("notification_log").delete()
        .eq("channel", "push")
        .eq("result", "processing")
        .in("deadline_id", claimed.map((item) => item.deadlineId));
      if (error) failures.push(`log-cleanup:${userId}`);
      failures.push(`delivery:${userId}`);
    }
  }

  return NextResponse.json({
    sent: successfulNotifications,
    users: pending.size,
    failures,
  }, { status: failures.length ? 502 : 200 });
}

export async function GET(request: Request) {
  return runNotifications(request);
}

export async function POST(request: Request) {
  return runNotifications(request);
}
