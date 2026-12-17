import { Suspense } from "react";
import { LoginForm } from "@/components/login-form";

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <main className="main" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <Suspense fallback={<LoginForm />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const messages: Record<string, string> = {
    configuracao: "Supabase não configurado.",
    "link-invalido": "Este link de acesso não é válido.",
    otp_expired: "Este link expirou ou já foi usado. Solicite um novo link e abra-o logo em seguida.",
  };
  const isPkceVerifierError = params.error?.toLowerCase().includes("pkce code verifier not found");
  const initialMessage = isPkceVerifierError
    ? "O link foi aberto em outro navegador ou perfil, ou os cookies foram apagados. Peça um novo link nesta mesma aba e abra-o no mesmo navegador e perfil."
    : params.error
      ? messages[params.error] ?? `Falha no login: ${params.error}`
      : "";
  return <LoginForm initialMessage={initialMessage} />;
}
