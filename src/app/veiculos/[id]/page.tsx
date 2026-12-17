"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase";

import { daysRemaining, getDeadlineStatus, todayInSaoPaulo } from "@/lib/deadlines";

type Vehicle = { id: string; nickname: string; plate: string; type: string };
type Deadline = { id: string; vehicleId: string; title: string; dueDate: string; milestones: number[]; status: "ativo" | "renovado" | "arquivado" };

export default function VehicleDetailPage() {
  const params = useParams<{ id: string }>();
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [today, setToday] = useState("2026-12-16");
  const [uploadMessage, setUploadMessage] = useState("");

  useEffect(() => {
    const savedVehicles = localStorage.getItem("asc-vehicles");
    const savedDeadlines = localStorage.getItem("asc-deadlines");
    queueMicrotask(() => {
      const vehicles: Vehicle[] = savedVehicles ? JSON.parse(savedVehicles) : [];
      setVehicle(vehicles.find((item) => item.id === params.id) ?? {
        id: params.id,
        nickname: "Veículo",
        plate: "---",
        type: "Outro",
      });
      setDeadlines(savedDeadlines ? JSON.parse(savedDeadlines).filter((item: Deadline) => item.vehicleId === params.id) : []);
      setToday(todayInSaoPaulo(new Date()));
    });
  }, [params.id]);

  if (!vehicle) return <main className="main">Carregando veículo...</main>;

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
  );
}
