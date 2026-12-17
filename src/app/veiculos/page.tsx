"use client";

import { FormEvent, useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import Link from "next/link";

type Vehicle = {
  id: string;
  nickname: string;
  plate: string;
  type: string;
  next: string;
};

export default function VehiclesPage() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const saved = localStorage.getItem("asc-vehicles");
    if (saved) {
      queueMicrotask(() => setVehicles(JSON.parse(saved).map((vehicle: { id: string; nickname: string; plate: string; type: string }) => ({
        id: vehicle.id,
        nickname: vehicle.nickname,
        plate: vehicle.plate,
        type: vehicle.type,
        next: "Nenhum prazo cadastrado",
      }))));
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const { data: remote, error } = await supabase
        .from("vehicles")
        .select("id,nickname,plate,type")
        .eq("active", true);
      if (error) {
        setMessage("Não foi possível carregar veículos. Verifique a migração e as políticas RLS.");
        return;
      }
      setVehicles((remote ?? []).map((vehicle) => ({
        id: vehicle.id,
        nickname: vehicle.nickname,
        plate: vehicle.plate ?? "",
        type: vehicle.type,
        next: "Nenhum prazo cadastrado",
      })));
    });
  }, []);

  async function addVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const vehicle = {
      id: crypto.randomUUID(),
      nickname: String(form.get("nickname")),
      plate: String(form.get("plate")).toUpperCase(),
      type: String(form.get("type")),
      currentKm: Number(form.get("currentKm") || 0),
      next: "Nenhum prazo cadastrado",
    };

    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) {
        setMessage("Sua sessão expirou. Entre novamente para salvar o veículo.");
        return;
      }
      const vehicleType = ({
        Carro: "carro",
        Moto: "moto",
        Caminhão: "caminhao",
        Outro: "outro",
      } as const)[vehicle.type as "Carro" | "Moto" | "Caminhão" | "Outro"];
      const { error } = await supabase.from("vehicles").insert({
        id: vehicle.id,
        user_id: session.user.id,
        nickname: vehicle.nickname,
        plate: vehicle.plate,
        type: vehicleType,
        current_km: vehicle.currentKm || null,
        active: true,
      });
      if (error) {
        setMessage(`Não foi possível salvar o veículo: ${error.message}`);
        return;
      }
    }
    const nextVehicles = [...vehicles, vehicle];
    setVehicles(nextVehicles);
    localStorage.setItem("asc-vehicles", JSON.stringify(nextVehicles));
    setMessage("");
    setOpen(false);
  }

  return (
    <main className="main" style={{ minHeight: "100vh" }}>
      <header className="topbar"><div><span className="muted">Sua frota</span><h1>Veículos</h1></div><Link className="small-btn" href="/motoristas" style={{ textDecoration: "none" }}>Motoristas</Link><button className="primary" onClick={() => setOpen(true)}>+ Novo veículo</button></header>
      <section className="stats" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        {vehicles.map((vehicle) => (
          <article className="stat" key={vehicle.plate}>
            <Link href={`/veiculos/${vehicle.id}`}><strong>{vehicle.nickname}</strong></Link>
            <span>{vehicle.plate} · {vehicle.type}</span>
            <p className="muted">{vehicle.next}</p>
          </article>
        ))}
        {!vehicles.length && <p className="muted">Nenhum veículo cadastrado.</p>}
      </section>
      {message && <p className="muted" role="alert">{message}</p>}
      {open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={addVehicle}>
            <h2>Novo veículo</h2>
            <div className="grid-form">
              <label className="field">Apelido
                <input name="nickname" required placeholder="Ex.: Savana" />
              </label>
              <label className="field">Placa
                <input name="plate" required placeholder="ABC1D23" />
              </label>
              <label className="field full">Tipo
                <select name="type" required>
                  <option>Carro</option>
                  <option>Moto</option>
                  <option>Caminhão</option>
                  <option>Outro</option>
                </select>
              </label>
              <label className="field full">Quilometragem atual
                <input name="currentKm" type="number" min="0" placeholder="Opcional" />
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="small-btn" onClick={() => setOpen(false)}>Cancelar</button>
              <button className="primary" type="submit">Salvar veículo</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
