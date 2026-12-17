import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const authorization = request.headers.get("authorization");

  if (!url || !anonKey || !serviceKey || !authorization?.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Exclusão indisponível." }, { status: 503 });
  }

  const token = authorization.slice("Bearer ".length);
  const authClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) {
    return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });
  }

  const service = createClient(url, serviceKey);
  const { error: deleteError } = await service.auth.admin.deleteUser(authData.user.id);
  if (deleteError) {
    return NextResponse.json({ error: "Não foi possível excluir a conta." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
