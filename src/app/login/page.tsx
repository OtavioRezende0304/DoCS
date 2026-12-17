import { LoginForm } from "@/components/login-form";

export const instant = false;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const messages: Record<string, string> = {
    configuracao: "Supabase não configurado.",
    "link-invalido": "Este link de acesso não é válido.",
  };
  const initialMessage = params.error
    ? messages[params.error] ?? `Falha no login: ${params.error}`
    : "";
  return (
    <main className="main" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <LoginForm initialMessage={initialMessage} />
    </main>
  );
}
