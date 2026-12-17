"use client";

import { FormEvent, useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";


type Driver = { id: string; name: string; category: string; cnhExpiry: string; toxicologyExpiry: string };

export default function DriversPage() {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("asc-drivers");
    if (saved) queueMicrotask(() => setDrivers(JSON.parse(saved)));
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
    const next = [...drivers, driver];
    setDrivers(next);
    localStorage.setItem("asc-drivers", JSON.stringify(next));

    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        await supabase.from("drivers").insert({
          user_id: data.session.user.id,
          name: driver.name,
          cnh_category: driver.category,
          cnh_expiry: driver.cnhExpiry,
          toxicology_expiry: driver.toxicologyExpiry || null,
        });
      }
    }
    setOpen(false);
  }

  return (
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
  );
}
