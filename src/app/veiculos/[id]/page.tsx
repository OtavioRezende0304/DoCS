"use client";

import { useEffect, useState } from "react";
import { Suspense } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { AppShell } from "@/components/app-shell";

import { daysRemaining, getDeadlineStatus, todayInSaoPaulo } from "@/lib/deadlines";

type Vehicle = { id: string; nickname: string; plate: string; type: string };
type Deadline = { id: string; vehicleId: string; title: string; dueDate: string; milestones: number[]; status: "ativo" | "renovado" | "arquivado" };

export default function VehicleDetailPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <main className="main">Carregando veículo...</main>
        </AppShell>
      }
    >
      <VehicleDetailContent />
    </Suspense>
  );
}

function VehicleDetailContent() {
  const params = useParams<{ id: string }>();
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [today] = useState(() => todayInSaoPaulo(new Date()));
  const [uploadMessage, setUploadMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadedVehicleId, setLoadedVehicleId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadVehicle() {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        const vehicles: Vehicle[] = JSON.parse(localStorage.getItem("asc-vehicles") ?? "[]");
        const savedDeadlines: Deadline[] = JSON.parse(localStorage.getItem("asc-deadlines") ?? "[]");
        if (active) {
          setVehicle(vehicles.find((item) => item.id === params.id) ?? null);
          setDeadlines(savedDeadlines.filter((item) => item.vehicleId === params.id));
          setLoadError("");
          setLoadedVehicleId(params.id);
        }
        return;
      }

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (!active) return;
      if (sessionError || !sessionData.session) {
        setLoadError("Faça login novamente para ver este veículo.");
        setVehicle(null);
        setLoadedVehicleId(params.id);
        return;
      }

      const [{ data: remoteVehicle, error: vehicleError }, { data: remoteDeadlines, error: deadlinesError }] = await Promise.all([
        supabase.from("vehicles")
          .select("id,nickname,plate,type")
          .eq("id", params.id)
          .eq("active", true)
          .maybeSingle(),
        supabase.from("deadlines")
          .select("id,vehicle_id,title,due_date,own_milestones,status,type:document_types(name,default_milestones)")
          .eq("vehicle_id", params.id)
          .eq("status", "ativo"),
      ]);
      if (!active) return;
      if (vehicleError || deadlinesError) {
        setLoadError("Não foi possível carregar os dados deste veículo. Verifique a conexão e as permissões do Supabase.");
        setVehicle(null);
        setLoadedVehicleId(params.id);
        return;
      }
      if (!remoteVehicle) {
        setLoadError("Veículo não encontrado ou sem acesso.");
        setVehicle(null);
        setLoadedVehicleId(params.id);
        return;
      }

      setVehicle({
        id: remoteVehicle.id,
        nickname: remoteVehicle.nickname,
        plate: remoteVehicle.plate ?? "",
        type: remoteVehicle.type,
      });
      setDeadlines((remoteDeadlines ?? []).filter((item) => item.due_date).map((item) => {
        const type = Array.isArray(item.type) ? item.type[0] : item.type;
        return {
          id: item.id,
          vehicleId: item.vehicle_id,
          title: item.title ?? type?.name ?? "Prazo",
          dueDate: item.due_date ?? "",
          milestones: item.own_milestones?.length
            ? item.own_milestones
            : type?.default_milestones ?? [30, 15, 7, 1, 0],
          status: "ativo" as const,
        };
      }));
      setLoadError("");
      setLoadedVehicleId(params.id);
    }

    void loadVehicle();
    return () => {
      active = false;
    };
  }, [params.id]);

  const loading = loadedVehicleId !== params.id;

  if (loading) {
    return (
      <AppShell>
        <main className="main">Carregando veículo...</main>
      </AppShell>
    );
  }

  if (!vehicle) {
    return (
      <AppShell>
        <main className="main">
          <p className="muted" role="alert">{loadError || "Veículo não encontrado."}</p>
          <Link className="primary" href="/veiculos" style={{ textDecoration: "none" }}>Voltar para veículos</Link>
        </main>
      </AppShell>
    );
  }

  async function uploadAttachment(deadlineId: string, file?: File) {
    if (!file) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setUploadMessage("Configure o Supabase para guardar anexos privados.");
      return;
    }
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      setUploadMessage("Faça login para anexar documentos.");
      return;
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "-");
    const path = `${sessionData.session.user.id}/${deadlineId}/${crypto.randomUUID()}-${safeName}`;
    const { error } = await supabase.storage
      .from("deadline-attachments")
      .upload(path, file, { upsert: false, contentType: file.type });
    if (error) {
      setUploadMessage("Não foi possível guardar o anexo.");
      return;
    }
    const attachments = JSON.parse(localStorage.getItem("asc-attachments") ?? "{}");
    attachments[deadlineId] = path;
    localStorage.setItem("asc-attachments", JSON.stringify(attachments));
    setUploadMessage("Anexo privado guardado.");
  }

  return (
    <AppShell>
    <main className="main" style={{ minHeight: "100vh" }}>
      <header className="topbar">
        <div><span className="muted">{vehicle.plate} · {vehicle.type}</span><h1>{vehicle.nickname}</h1></div>
        <Link className="primary" href="/" style={{ textDecoration: "none" }}>Voltar ao painel</Link>
      </header>
      <section className="panel">
        <div className="panel-head"><h2>Prazos ativos</h2></div>
        {deadlines.filter((item) => item.status === "ativo").map((item) => {
          const status = getDeadlineStatus(item.dueDate, item.milestones, today);
          const remaining = daysRemaining(item.dueDate, today);
          return (
            <div className="deadline-row" key={item.id}>
              <span className={`status-dot dot-${status}`} />
              <div className="deadline-name"><strong>{item.title}</strong><span>{item.dueDate.split("-").reverse().join("/")}</span></div>
              <strong>{remaining >= 0 ? `${remaining} dias` : `${Math.abs(remaining)} dias atrasado`}</strong>
              <span />
              <label className="small-btn" style={{ cursor: "pointer", textAlign: "center" }}>
                Anexo
                <input
                  type="file"
                  accept=".pdf,image/*"
                  style={{ display: "none" }}
                  onChange={(event) => uploadAttachment(item.id, event.target.files?.[0])}
                />
              </label>
            </div>
          );
        })}
        {!deadlines.length && <p className="muted" style={{ padding: 18 }}>Nenhum prazo ativo para este veículo.</p>}
        {uploadMessage && <p className="muted" style={{ padding: 18 }}>{uploadMessage}</p>}
      </section>
    </main>
    </AppShell>
  );
}
