"use client";

import { FormEvent, useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { AppShell } from "@/components/app-shell";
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
  const [shareOpen, setShareOpen] = useState(false);
  const [shareVehicleId, setShareVehicleId] = useState("");
  const [shareEmail, setShareEmail] = useState("");
  const [shareRole, setShareRole] = useState("gestor");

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

  useEffect(() => {
    const client = createSupabaseBrowserClient();
    if (!client) return;
    const supabaseClient = client;
    let active = true;
    async function reloadVehicles() {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      if (!active || !sessionData.session) return;
      const { data: remote, error } = await supabaseClient
        .from("vehicles")
        .select("id,nickname,plate,type")
        .eq("active", true)
        .order("nickname");
      if (!error) {
        setVehicles((remote ?? []).map((vehicle) => ({
          id: vehicle.id,
          nickname: vehicle.nickname,
          plate: vehicle.plate ?? "",
          type: vehicle.type,
          next: "Nenhum prazo cadastrado",
        })));
      }
    }
    const channel = supabaseClient
      .channel("vehicles-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "vehicles" }, reloadVehicles)
      .subscribe();
    return () => {
      active = false;
      void supabaseClient.removeChannel(channel);
    };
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

  async function shareVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!shareVehicleId || !shareEmail.trim()) {
      setMessage("Selecione o veículo e informe o e-mail da pessoa.");
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session) {
      setMessage("Sua sessão expirou. Entre novamente.");
      return;
    }
    const { error } = await supabase.rpc("share_vehicle_by_email", {
      p_vehicle_id: shareVehicleId,
      p_email: shareEmail.trim(),
      p_role: shareRole,
    });
    if (error) {
      setMessage(`Não foi possível compartilhar: ${error.message}`);
      return;
    }
    setShareOpen(false);
    setShareEmail("");
    setMessage("Veículo compartilhado. A pessoa precisa usar o mesmo e-mail no app.");
  }

  return (
    <AppShell>
    <main className="main" style={{ minHeight: "100vh" }}>
      <header className="topbar"><div><span className="muted">Sua frota</span><h1>Veículos</h1></div><button className="primary" onClick={() => setOpen(true)}>+ Novo veículo</button></header>
      <section className="stats" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        {vehicles.map((vehicle) => (
          <article className="stat" key={vehicle.id}>
            <Link href={`/veiculos/${vehicle.id}`}><strong>{vehicle.nickname}</strong></Link>
            <span>{vehicle.plate} · {vehicle.type}</span>
            <p className="muted">{vehicle.next}</p>
            <button
              type="button"
              className="small-btn"
              onClick={() => {
                setShareVehicleId(vehicle.id);
                setShareOpen(true);
              }}
            >
              Compartilhar
            </button>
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
      {shareOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={shareVehicle}>
            <h2>Compartilhar veículo</h2>
            <div className="grid-form">
              <label className="field full">Veículo
                <select value={shareVehicleId} onChange={(event) => setShareVehicleId(event.target.value)}>
                  {vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.nickname}{vehicle.plate ? ` · ${vehicle.plate}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field full">E-mail da pessoa
                <input
                  type="email"
                  required
                  value={shareEmail}
                  onChange={(event) => setShareEmail(event.target.value)}
                  placeholder="nome@example.com"
                />
              </label>
              <label className="field full">Acesso
                <select value={shareRole} onChange={(event) => setShareRole(event.target.value)}>
                  <option value="gestor">Gestor — pode alterar prazos</option>
                  <option value="motorista">Motorista — somente consulta</option>
                </select>
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="small-btn" onClick={() => setShareOpen(false)}>Cancelar</button>
              <button className="primary" type="submit">Compartilhar</button>
            </div>
          </form>
        </div>
      )}
    </main>
    </AppShell>
  );
}
