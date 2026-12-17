"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { daysRemaining, defaultMilestones, getDeadlineStatus, todayInSaoPaulo } from "@/lib/deadlines";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { deadlineCreateSchema } from "@/lib/schemas";
import { AppShell } from "@/components/app-shell";


type Deadline = {
  id: string;
  vehicleId: string;
  title: string;
  type: string;
  dueDate: string;
  milestones: number[];
  status: "ativo" | "renovado" | "arquivado";
  snoozedUntil?: string;
  dueKm?: number;
};

type Vehicle = {
  id: string;
  nickname: string;
  plate: string;
  type: string;
};

type DeadlineHistory = {
  deadlineId: string;
  previousDueDate: string;
  renewedAt: string;
};

const typeLabels: Record<string, string> = {
  licenciamento: "Licenciamento",
  ipva: "IPVA",
  seguro: "Seguro",
  tag: "Tag de pedágio",
  cnh: "CNH",
  toxico: "Exame toxicológico",
  revisao: "Revisão e óleo",
  extintor: "Extintor",
  multa: "Multa",
  outros: "Outros",
};

export default function Dashboard() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [vehicleFilter, setVehicleFilter] = useState("todos");
  const [typeFilter, setTypeFilter] = useState("todos");
  const [modal, setModal] = useState<"prazo" | "renovar" | null>(null);
  const [selectedDeadline, setSelectedDeadline] = useState<Deadline | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [today, setToday] = useState("2026-12-16");
  const [history, setHistory] = useState<DeadlineHistory[]>([]);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const savedVehicles = localStorage.getItem("asc-vehicles");
    const savedDeadlines = localStorage.getItem("asc-deadlines");
    const savedHistory = localStorage.getItem("asc-deadline-history");
    queueMicrotask(() => {
      if (savedVehicles) setVehicles(JSON.parse(savedVehicles));
      if (savedDeadlines) setDeadlines(JSON.parse(savedDeadlines));
      if (savedHistory) setHistory(JSON.parse(savedHistory));
      setToday(todayInSaoPaulo(new Date()));
      setHydrated(true);
    });

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const [{ data: remoteVehicles, error: vehiclesError }, { data: remoteDeadlines, error: deadlinesError }] = await Promise.all([
        supabase.from("vehicles").select("id,nickname,plate,type").eq("active", true),
        supabase.from("deadlines").select("id,vehicle_id,type_id,title,due_date,own_milestones,status,snoozed_until,type:document_types(name,default_milestones)").eq("status", "ativo"),
      ]);
      if (vehiclesError || deadlinesError) {
        setFeedback("Não foi possível carregar os dados do Supabase. Verifique a migração e as políticas RLS.");
        return;
      }
      setVehicles((remoteVehicles ?? []).map((item) => ({
        id: item.id,
        nickname: item.nickname,
        plate: item.plate ?? "",
        type: item.type,
      })));
      setDeadlines((remoteDeadlines ?? []).filter((item) => item.due_date).map((item) => {
        const type = Array.isArray(item.type) ? item.type[0] : item.type;
        const normalizedType = Object.entries(typeLabels).find(([, label]) => label === type?.name)?.[0] ?? "outros";
        return {
          id: item.id,
          vehicleId: item.vehicle_id,
          title: item.title ?? type?.name ?? "Prazo",
          type: normalizedType,
          dueDate: item.due_date!,
          milestones: item.own_milestones?.length ? item.own_milestones : type?.default_milestones ?? [30, 15, 7, 1, 0],
          status: item.status,
          snoozedUntil: item.snoozed_until ?? undefined,
        };
      }));
    });
  }, []);

  useEffect(() => {
    const client = createSupabaseBrowserClient();
    if (!client) return;
    const supabaseClient = client;
    let active = true;

    async function reloadRemoteData() {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      if (!active || !sessionData.session) return;
      const [{ data: remoteVehicles, error: vehiclesError }, { data: remoteDeadlines, error: deadlinesError }] =
        await Promise.all([
          supabaseClient.from("vehicles").select("id,nickname,plate,type").eq("active", true),
          supabaseClient.from("deadlines")
            .select("id,vehicle_id,type_id,title,due_date,own_milestones,status,snoozed_until,type:document_types(name,default_milestones)")
            .eq("status", "ativo"),
        ]);
      if (!active || vehiclesError || deadlinesError) return;
      setVehicles((remoteVehicles ?? []).map((item) => ({
        id: item.id,
        nickname: item.nickname,
        plate: item.plate ?? "",
        type: item.type,
      })));
      setDeadlines((remoteDeadlines ?? []).filter((item) => item.due_date).map((item) => {
        const type = Array.isArray(item.type) ? item.type[0] : item.type;
        const normalizedType = Object.entries(typeLabels).find(([, label]) => label === type?.name)?.[0] ?? "outros";
        return {
          id: item.id,
          vehicleId: item.vehicle_id,
          title: item.title ?? type?.name ?? "Prazo",
          type: normalizedType,
          dueDate: item.due_date!,
          milestones: item.own_milestones?.length
            ? item.own_milestones
            : type?.default_milestones ?? [30, 15, 7, 1, 0],
          status: item.status,
          snoozedUntil: item.snoozed_until ?? undefined,
        };
      }));
    }

    const channel = supabaseClient
      .channel("dashboard-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "vehicles" }, reloadRemoteData)
      .on("postgres_changes", { event: "*", schema: "public", table: "deadlines" }, reloadRemoteData)
      .subscribe();

    return () => {
      active = false;
      void supabaseClient.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem("asc-vehicles", JSON.stringify(vehicles));
    localStorage.setItem("asc-deadlines", JSON.stringify(deadlines));
    localStorage.setItem("asc-deadline-history", JSON.stringify(history));
  }, [vehicles, deadlines, history, hydrated]);

  const visible = useMemo(() => deadlines
    .filter((item) => item.status === "ativo")
    .filter((item) => vehicleFilter === "todos" || item.vehicleId === vehicleFilter)
    .filter((item) => typeFilter === "todos" || item.type === typeFilter)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)), [deadlines, vehicleFilter, typeFilter]);

  const statusFor = (item: Deadline) => getDeadlineStatus(item.dueDate, item.milestones, today);
  const counts = {
    vencido: visible.filter((item) => statusFor(item) === "vencido").length,
    urgente: visible.filter((item) => statusFor(item) === "urgente").length,
    atencao: visible.filter((item) => statusFor(item) === "atencao").length,
    emDia: visible.filter((item) => statusFor(item) === "em-dia").length,
  };

  useEffect(() => {
    const badgeNavigator = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    const pending = visible.length;
    if (pending > 0) {
      badgeNavigator.setAppBadge?.(pending).catch(() => undefined);
    } else {
      badgeNavigator.clearAppBadge?.().catch(() => undefined);
    }
  }, [visible]);

  async function openFloatingWindow() {
    const pip = window as Window & {
      documentPictureInPicture?: {
        requestWindow: (options: { width: number; height: number }) => Promise<Window>;
      };
    };
    if (pip.documentPictureInPicture) {
      const pipWindow = await pip.documentPictureInPicture.requestWindow({ width: 320, height: 420 });
      pipWindow.document.title = "Pendências";
      pipWindow.document.body.style.margin = "0";
      const frame = pipWindow.document.createElement("iframe");
      frame.src = "/mini";
      frame.style.width = "100%";
      frame.style.height = "100%";
      frame.style.border = "0";
      pipWindow.document.body.append(frame);
      return;
    }
    window.open("/mini", "asc-mini", "width=320,height=420,resizable=yes");
  }

  const vehicleName = (id: string) => vehicles.find((item) => item.id === id)?.nickname ?? "Veículo";

  async function addDeadline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const type = String(form.get("type"));
    const typeName = typeLabels[type] ?? "Outros";
    const customMilestones = String(form.get("milestones") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .map(Number)
      .filter((value) => Number.isInteger(value) && value >= 0);
    const milestones = customMilestones.length
      ? [...new Set(customMilestones)].sort((a, b) => b - a)
      : [...(defaultMilestones[type] ?? defaultMilestones.outros)];
    const dueKmValue = String(form.get("dueKm") ?? "");
    const dueKm = dueKmValue ? Number(dueKmValue) : undefined;
    const id = crypto.randomUUID();
    const deadline: Deadline = {
      id,
      vehicleId: String(form.get("vehicle")),
      title: typeName,
      type,
      dueDate: String(form.get("dueDate")),
      milestones,
      status: "ativo",
      dueKm,
    };
    const parsed = deadlineCreateSchema.safeParse({
      vehicleId: deadline.vehicleId,
      type: deadline.type,
      title: deadline.title,
      dueDate: deadline.dueDate,
      milestones: deadline.milestones,
    });
    if (!parsed.success) {
      window.alert("Revise os dados do prazo.");
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) {
        setFeedback("Sua sessão expirou. Entre novamente para salvar o prazo.");
        return;
      }
      const { data: documentType, error: typeError } = await supabase
          .from("document_types")
          .select("id")
          .ilike("name", typeName)
          .maybeSingle();
      if (typeError || !documentType) {
        setFeedback(`Tipo de documento não encontrado no banco: ${typeName}. Execute a migração SQL.`);
        return;
      }
      const { data: inserted, error } = await supabase.from("deadlines").insert({
        vehicle_id: deadline.vehicleId,
        type_id: documentType.id,
        title: deadline.title,
        due_date: deadline.dueDate,
        due_km: deadline.dueKm ?? null,
        own_milestones: deadline.milestones,
        status: "ativo",
      }).select("id").single();
      if (error || !inserted) {
        setFeedback(`Não foi possível salvar o prazo: ${error?.message ?? "registro não retornado"}`);
        return;
      }
      deadline.id = inserted.id;
    }
    setDeadlines((current) => [...current, deadline]);
    setFeedback("");
    setModal(null);
  }

  async function renewDeadline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDeadline) return;
    const form = new FormData(event.currentTarget);
    const nextDate = String(form.get("nextDate"));
    const entry = {
      deadlineId: selectedDeadline.id,
      previousDueDate: selectedDeadline.dueDate,
      renewedAt: today,
    };
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { error: historyError } = await supabase.from("deadline_history").insert({
        deadline_id: selectedDeadline.id,
        previous_due_date: selectedDeadline.dueDate,
        renewed_at: today,
      });
      if (historyError) {
        setFeedback(`Não foi possível guardar o histórico: ${historyError.message}`);
        return;
      }
      const { error: updateError } = await supabase.from("deadlines").update({
        due_date: nextDate,
        snoozed_until: null,
      }).eq("id", selectedDeadline.id);
      if (updateError) {
        setFeedback(`Histórico guardado, mas não foi possível renovar o prazo: ${updateError.message}`);
        return;
      }
    }
    setHistory((current) => [...current, entry]);
    setDeadlines((current) => current.map((item) => item.id === selectedDeadline.id
      ? { ...item, dueDate: nextDate, snoozedUntil: undefined }
      : item));
    setFeedback("");
    setModal(null);
  }

  async function snooze(id: string, days: number) {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    const snoozedUntil = date.toISOString().slice(0, 10);
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) {
        setFeedback("Sua sessão expirou. Entre novamente para adiar o aviso.");
        return;
      }
      const { error } = await supabase.from("deadlines").update({ snoozed_until: snoozedUntil }).eq("id", id);
      if (error) {
        setFeedback(`Não foi possível adiar o aviso: ${error.message}`);
        return;
      }
    }
    setDeadlines((current) => current.map((item) => item.id === id ? { ...item, snoozedUntil } : item));
    setFeedback("");
  }

  return (
    <AppShell>
      <main className="main">
        <header className="topbar">
          <div>
            <span className="muted">Painel de prazos</span>
            <h1>Bom dia</h1>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="small-btn" onClick={openFloatingWindow}>Janela flutuante</button>
            <button className="primary" onClick={() => setModal("prazo")}>+ Novo prazo</button>
          </div>
        </header>

        <section className="stats">
          <div className="stat red"><strong>{counts.vencido}</strong><span>Vencidos</span></div>
          <div className="stat orange"><strong>{counts.urgente}</strong><span>Urgentes</span></div>
          <div className="stat yellow"><strong>{counts.atencao}</strong><span>Em atenção</span></div>
          <div className="stat green"><strong>{counts.emDia}</strong><span>Em dia</span></div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Próximos vencimentos</h2>
            <div className="controls">
              <select className="select" value={vehicleFilter} onChange={(event) => setVehicleFilter(event.target.value)}>
                <option value="todos">Todos veículos</option>
                {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.nickname}</option>)}
              </select>
              <select className="select" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                <option value="todos">Todos tipos</option>
                {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>

          {feedback && <p className="muted" role="alert" style={{ padding: "0 18px" }}>{feedback}</p>}
          {!visible.length && <p className="muted" style={{ padding: 18 }}>Nenhum prazo cadastrado. Adicione um veículo e depois cadastre o primeiro prazo.</p>}
          {visible.map((item) => {
            const status = statusFor(item);
            const remaining = daysRemaining(item.dueDate, today);
            return (
              <div className="deadline-row" key={item.id}>
                <span className={`status-dot dot-${status}`} />
                <div className="deadline-name">
                  <strong>{item.title}</strong>
                  <span>{vehicleName(item.vehicleId)} · {item.dueDate.split("-").reverse().join("/")}</span>
                </div>
                <div>
                  <strong>{remaining >= 0 ? `${remaining} dias` : `${Math.abs(remaining)} dias atrasado`}</strong>
                </div>
                <span className="muted">{status === "vencido" ? "Vencido" : status === "urgente" ? "Urgente" : status === "atencao" ? "Atenção" : "Em dia"}</span>
                <div className="action-row">
                  <button className="small-btn" onClick={() => { setSelectedDeadline(item); setModal("renovar"); }}>Renovado</button>
                  <button className="small-btn" onClick={() => snooze(item.id, 1)}>1d</button>
                  <button className="small-btn" onClick={() => snooze(item.id, 3)}>3d</button>
                  <button className="small-btn" onClick={() => snooze(item.id, 7)}>7d</button>
                </div>
              </div>
            );
          })}
        </section>
      </main>

      {modal === "prazo" && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={addDeadline}>
            <h2>Novo prazo</h2>
            <div className="grid-form">
              <label className="field">Veículo
                <select name="vehicle" required>
                  {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.nickname} · {vehicle.plate}</option>)}
                </select>
              </label>
              <label className="field">Tipo
                <select name="type" required>
                  {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="field full">Data de vencimento
                <input name="dueDate" type="date" required />
              </label>
              <label className="field full">Quilometragem (opcional)
                <input name="dueKm" type="number" min="0" placeholder="Ex.: 120000" />
              </label>
              <label className="field full">Avisos personalizados
                <input name="milestones" placeholder="Ex.: 30, 15, 7, 1, 0" />
                <span className="muted">Deixe vazio para usar os avisos sugeridos.</span>
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="small-btn" onClick={() => setModal(null)}>Cancelar</button>
              <button className="primary" type="submit">Salvar prazo</button>
            </div>
          </form>
        </div>
      )}

      {modal === "renovar" && selectedDeadline && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={renewDeadline}>
            <h2>Renovar {selectedDeadline.title}</h2>
            <label className="field">Nova data de vencimento
              <input name="nextDate" type="date" required defaultValue={selectedDeadline.dueDate} />
            </label>
            <div className="modal-actions">
              <button type="button" className="small-btn" onClick={() => setModal(null)}>Cancelar</button>
              <button className="primary" type="submit">Salvar renovação</button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
