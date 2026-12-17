import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { daysRemaining, todayInSaoPaulo } from "@/lib/deadlines";

type EmailDueItem = {
  id: string;
  title: string | null;
  due_date: string;
  vehicleName: string;
  remaining: number;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

async function sendDailyEmail(request: Request) {
  if (!process.env.CRON_SECRET && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 503 });
  }
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const resendKey = process.env.RESEND_API_KEY;
  const emailFrom = process.env.EMAIL_FROM;
  if (!url || !serviceKey || !resendKey || !emailFrom) {
    return NextResponse.json({ error: "Configuração de e-mail incompleta." }, { status: 503 });
  }

  const supabase = createClient(url, serviceKey);
  const resend = new Resend(resendKey);
  const [{ data: users, error: usersError }, { data: deadlines, error: deadlinesError }] = await Promise.all([
    supabase.from("users").select("id,email,channels,timezone").contains("channels", ["email"]),
    supabase.from("deadlines")
      .select("id,title,due_date,status,vehicle:vehicles(user_id,nickname)")
      .eq("status", "ativo"),
  ]);
  if (usersError || deadlinesError) {
    return NextResponse.json({ error: "Não foi possível consultar os dados do resumo." }, { status: 500 });
  }

  const failures: string[] = [];
  let sentCount = 0;

  for (const user of users ?? []) {
    const timeZone = user.timezone || "America/Sao_Paulo";
    const today = todayInSaoPaulo(new Date(), timeZone);
    const dueItems: EmailDueItem[] = (deadlines ?? []).flatMap((deadline): EmailDueItem[] => {
      if (!deadline.due_date) return [];
      const vehicle = Array.isArray(deadline.vehicle) ? deadline.vehicle[0] : deadline.vehicle;
      if (vehicle?.user_id !== user.id) return [];
      const remaining = daysRemaining(deadline.due_date, today);
      return remaining <= 30
        ? [{
            id: deadline.id,
            title: deadline.title,
            due_date: deadline.due_date,
            vehicleName: vehicle.nickname,
            remaining,
          }]
        : [];
    });
    if (!dueItems.length) continue;

    const claimed: EmailDueItem[] = [];
    for (const item of dueItems) {
      const { error } = await supabase.from("notification_log").insert({
        deadline_id: item.id,
        due_date: item.due_date,
        milestone: item.remaining,
        channel: "email",
        result: "processing",
      });
      if (error?.code === "23505") continue;
      if (error) {
        failures.push(`log:${item.id}`);
        continue;
      }
      claimed.push(item);
    }
    if (!claimed.length) continue;

    const listItems = claimed.map((item) =>
      `<li><strong>${escapeHtml(item.title ?? "Prazo")}</strong> — ${escapeHtml(item.vehicleName)}: ${escapeHtml(item.due_date)} (${item.remaining} dias)</li>`
    ).join("");

    const { error: sendError } = await resend.emails.send({
      from: emailFrom,
      to: user.email,
      subject: `${claimed.length} pendência(s) de veículo`,
      html: `<h2>Resumo de vencimentos</h2><ul>${listItems}</ul>`,
    });

    if (sendError) {
      failures.push(`email:${user.id}`);
      const { error } = await supabase.from("notification_log").delete()
        .eq("channel", "email")
        .eq("result", "processing")
        .in("deadline_id", claimed.map((item) => item.id));
      if (error) failures.push(`log-cleanup:${user.id}`);
      continue;
    }

    sentCount += 1;
    for (const item of claimed) {
      const { error } = await supabase.from("notification_log").update({
        sent_at: new Date().toISOString(),
        result: "sent",
      }).eq("deadline_id", item.id)
        .eq("due_date", item.due_date)
        .eq("milestone", item.remaining)
        .eq("channel", "email");
      if (error) failures.push(`log-update:${item.id}`);
    }
  }

  return NextResponse.json({ sent: sentCount, failures }, { status: failures.length ? 502 : 200 });
}

export async function GET(request: Request) {
  return sendDailyEmail(request);
}

export async function POST(request: Request) {
  return sendDailyEmail(request);
}
