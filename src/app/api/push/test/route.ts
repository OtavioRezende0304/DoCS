import { createClient } from "@supabase/supabase-js";
import * as webPush from "web-push";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { pushSubscriptionSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!url || !anonKey || !serviceKey || !publicKey || !privateKey || !subject) {
    return NextResponse.json({ error: "Configuração de push incompleta." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo da solicitação inválido." }, { status: 400 });
  }
  const parsed = pushSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Assinatura de push inválida." }, { status: 400 });
  }

  const cookieStore = await cookies();
  const authClient = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (values) => values.forEach((cookie) =>
        cookieStore.set(cookie.name, cookie.value, cookie.options)
      ),
    },
  });
  const { data: { user }, error: authError } = await authClient.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Faça login novamente para testar as notificações." }, { status: 401 });
  }

  const service = createClient(url, serviceKey);
  const { data: saved, error: savedError } = await service
    .from("push_subscriptions")
    .select("endpoint,p256dh,auth")
    .eq("user_id", user.id)
    .eq("endpoint", parsed.data.endpoint)
    .eq("active", true)
    .maybeSingle();

  if (savedError || !saved) {
    return NextResponse.json({ error: "Ative ou salve a assinatura deste dispositivo primeiro." }, { status: 404 });
  }

  webPush.setVapidDetails(subject, publicKey, privateKey);
  try {
    await webPush.sendNotification({
      endpoint: saved.endpoint,
      keys: { p256dh: saved.p256dh, auth: saved.auth },
    }, JSON.stringify({
      title: "Notificação de teste",
      body: "Seu app está configurado para receber avisos.",
      url: "/",
    }));
    await service.from("push_subscriptions")
      .update({ last_success_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .eq("endpoint", saved.endpoint);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const statusCode = typeof error === "object" && error && "statusCode" in error
      ? Number(error.statusCode)
      : 500;
    return NextResponse.json({ error: "Falha ao enviar push. Verifique a assinatura e as chaves VAPID." }, { status: statusCode });
  }
}
