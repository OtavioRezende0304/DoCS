"use client";

import { FormEvent, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";

export function LoginForm({ initialMessage = "" }: { initialMessage?: string }) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState(initialMessage);

  async function sendMagicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setMessage("Configure o Supabase antes de ativar o login.");
      return;
    }
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    setMessage(error ? `Não foi possível enviar o link: ${error.message}` : "Link enviado. Confira seu e-mail.");
  }

  async function loginWithGoogle() {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setMessage("Configure o Supabase antes de ativar o login.");
      return;
    }
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  }

  return (
    <form className="panel" style={{ width: "min(420px, 100%)", padding: 24 }} onSubmit={sendMagicLink}>
      <div className="brand" style={{ color: "#173c35" }}><span className="brand-mark">V</span> Vencimentos</div>
      <h1 style={{ margin: "0 0 8px" }}>Entrar na sua conta</h1>
      <p className="muted" style={{ marginBottom: 18 }}>Receba um link seguro no seu e-mail.</p>
      <label className="field">E-mail
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
      </label>
      <button className="primary" style={{ width: "100%", marginTop: 12 }} type="submit">Enviar link mágico</button>
      <button type="button" className="small-btn" style={{ width: "100%", marginTop: 8 }} onClick={loginWithGoogle}>Entrar com Google</button>
      {message && <p className="muted" role="status">{message}</p>}
    </form>
  );
}
