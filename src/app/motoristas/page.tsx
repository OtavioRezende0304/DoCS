"use client";

import { FormEvent, useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { AppShell } from "@/components/app-shell";


type Driver = { id: string; name: string; category: string; cnhExpiry: string; toxicologyExpiry: string };

export default function DriversPage() {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      const saved = localStorage.getItem("asc-drivers");
      if (saved) queueMicrotask(() => setDrivers(JSON.parse(saved)));
      return;
    }

    supabase.auth.getSession().then(async ({ data, error: sessionError }) => {
      if (sessionError) {
        setMessage(`Não foi possível verificar sua sessão: ${sessionError.message}`);
        return;
      }
      if (!data.session) {
        const saved = localStorage.getItem("asc-drivers");
        if (saved) setDrivers(JSON.parse(saved));
        return;
      }

      const { data: remoteDrivers, error } = await supabase.from("drivers")
        .select("id,name,cnh_category,cnh_expiry,toxicology_expiry")
        .order("created_at", { ascending: false });
      if (error) {
        setMessage(`Não foi possível carregar motoristas: ${error.message}`);
        return;
      }

      const loaded = (remoteDrivers ?? []).map((driver) => ({
        id: driver.id,
        name: driver.name,
        category: driver.cnh_category ?? "",
        cnhExpiry: driver.cnh_expiry ?? "",
        toxicologyExpiry: driver.toxicology_expiry ?? "",
      }));
      setDrivers(loaded);
      localStorage.setItem("asc-drivers", JSON.stringify(loaded));
    });
  }, []);

  useEffect(() => {
    const client = createSupabaseBrowserClient();
    if (!client) return;
    const supabaseClient = client;
    let active = true;
    async function reloadDrivers() {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      if (!active || !sessionData.session) return;
      const { data: remoteDrivers, error } = await supabaseClient
        .from("drivers")
        .select("id,name,cnh_category,cnh_expiry,toxicology_expiry")
        .order("created_at", { ascending: false });
      if (error) return;
      const loaded = (remoteDrivers ?? []).map((driver) => ({
        id: driver.id,
        name: driver.name,
        category: driver.cnh_category ?? "",
        cnhExpiry: driver.cnh_expiry ?? "",
        toxicologyExpiry: driver.toxicology_expiry ?? "",
      }));
      setDrivers(loaded);
      localStorage.setItem("asc-drivers", JSON.stringify(loaded));
    }
    const channel = supabaseClient
      .channel("drivers-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "drivers" }, reloadDrivers)
      .subscribe();
    return () => {
      active = false;
      void supabaseClient.removeChannel(channel);
    };
  }, []);

  async function addDriver(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const driver: Driver = {
      id: crypto.randomUUID(),
      name: String(form.get("name")),
      category: String(form.get("category")),
      cnhExpiry: String(form.get("cnhExpiry")),
      toxicologyExpiry: String(form.get("toxicologyExpiry") ?? ""),
    };
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session) {
        setMessage("Sua sessão expirou. Entre novamente para salvar o motorista.");
        return;
      }
      const { error } = await supabase.from("drivers").insert({
        id: driver.id,
        user_id: data.session.user.id,
        name: driver.name,
        cnh_category: driver.category,
        cnh_expiry: driver.cnhExpiry,
        toxicology_expiry: driver.toxicologyExpiry || null,
      });
      if (error) {
        setMessage(`Não foi possível salvar o motorista: ${error.message}`);
        return;
      }
    }
    const next = [...drivers, driver];
    setDrivers(next);
    localStorage.setItem("asc-drivers", JSON.stringify(next));
    setMessage("");
    setOpen(false);
  }

  return (
    <AppShell>
    <main className="main" style={{ minHeight: "100vh" }}>
      <header className="topbar">
        <div><span className="muted">Condutores</span><h1>Motoristas</h1></div>
        <button className="primary" onClick={() => setOpen(true)}>+ Novo motorista</button>
      </header>
      <section className="stats" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        {drivers.map((driver) => (
          <article className="stat" key={driver.id}>
            <strong>{driver.name}</strong>
            <span>CNH {driver.category || "-"} · vence {driver.cnhExpiry || "-"}</span>
            {driver.toxicologyExpiry && <p className="muted">Toxicológico: {driver.toxicologyExpiry}</p>}
          </article>
        ))}
        {!drivers.length && <p className="muted">Nenhum motorista cadastrado.</p>}
      </section>
      {message && <p className="muted" role="alert">{message}</p>}
      {open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={addDriver}>
            <h2>Novo motorista</h2>
            <div className="grid-form">
              <label className="field full">Nome
                <input name="name" required />
              </label>
              <label className="field">Categoria da CNH
                <select name="category"><option>C</option><option>D</option><option>E</option><option>AB</option></select>
              </label>
              <label className="field">Validade da CNH
                <input name="cnhExpiry" type="date" required />
              </label>
              <label className="field full">Validade toxicológica
                <input name="toxicologyExpiry" type="date" />
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="small-btn" onClick={() => setOpen(false)}>Cancelar</button>
              <button className="primary" type="submit">Salvar motorista</button>
            </div>
          </form>
        </div>
      )}
    </main>
    </AppShell>
  );
}
