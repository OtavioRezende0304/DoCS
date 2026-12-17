"use client";

import { useEffect, useState } from "react";
import { daysRemaining, getDeadlineStatus, todayInSaoPaulo } from "@/lib/deadlines";
import { createSupabaseBrowserClient } from "@/lib/supabase";


type Deadline = {
  id: string;
  vehicleId: string;
  title: string;
  dueDate: string;
  milestones: number[];
  status: "ativo" | "renovado" | "arquivado";
};

type Vehicle = { id: string; nickname: string; plate: string };

export default function MiniWindowPage() {
  const [items, setItems] = useState<Deadline[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [today, setToday] = useState("2026-12-16");

  function refresh() {
    const savedVehicles = JSON.parse(localStorage.getItem("asc-vehicles") ?? "[]");
    const savedDeadlines = JSON.parse(localStorage.getItem("asc-deadlines") ?? "[]");
    const currentToday = todayInSaoPaulo(new Date());
    setVehicles(savedVehicles);
    setToday(currentToday);
    setItems(savedDeadlines
      .filter((item: Deadline) => item.status === "ativo")
      .filter((item: Deadline) => getDeadlineStatus(item.dueDate, item.milestones, currentToday) !== "em-dia")
      .sort((a: Deadline, b: Deadline) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 5));
  }

  useEffect(() => {
    queueMicrotask(refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  function vehicleName(id: string) {
    return vehicles.find((item) => item.id === id)?.nickname ?? "Veículo";
  }

  async function snooze(id: string, days: number) {
    const saved = JSON.parse(localStorage.getItem("asc-deadlines") ?? "[]") as Deadline[];
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    const snoozedUntil = date.toISOString().slice(0, 10);
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { error } = await supabase.from("deadlines")
        .update({ snoozed_until: snoozedUntil })
        .eq("id", id);
      if (error) {
        window.alert(`Não foi possível adiar o aviso: ${error.message}`);
        return;
      }
    }
    localStorage.setItem("asc-deadlines", JSON.stringify(saved.map((item) =>
      item.id === id ? { ...item, snoozedUntil } : item
    )));
    refresh();
  }

  async function renew(id: string) {
    const nextDate = window.prompt("Nova data de vencimento (AAAA-MM-DD)");
    if (!nextDate || !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return;
    const saved = JSON.parse(localStorage.getItem("asc-deadlines") ?? "[]") as Deadline[];
    const deadline = saved.find((item) => item.id === id);
    const supabase = createSupabaseBrowserClient();
    if (supabase && deadline) {
      const { error: historyError } = await supabase.from("deadline_history").insert({
        deadline_id: id,
        previous_due_date: deadline.dueDate,
        renewed_at: today,
      });
      if (historyError) {
        window.alert(`Não foi possível registrar o histórico: ${historyError.message}`);
        return;
      }
      const { error } = await supabase.from("deadlines")
        .update({ due_date: nextDate, snoozed_until: null })
        .eq("id", id);
      if (error) {
        window.alert(`Não foi possível renovar o prazo: ${error.message}`);
        return;
      }
    }
    localStorage.setItem("asc-deadlines", JSON.stringify(saved.map((item) =>
      item.id === id ? { ...item, dueDate: nextDate } : item
    )));
    refresh();
  }

  return (
    <main style={{ margin: 0, minHeight: "100vh", background: "#f6f3ec", color: "#1e2d29", padding: 12, boxSizing: "border-box" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <strong>Pendências</strong>
        <span style={{ color: "#738078", fontSize: 12 }}>{items.length} itens</span>
      </header>
      {items.map((item) => {
        const status = getDeadlineStatus(item.dueDate, item.milestones, today);
        const remaining = daysRemaining(item.dueDate, today);
        const color = status === "vencido" ? "#d94c4c" : status === "urgente" ? "#e48a36" : "#d5b42d";
        return (
          <article key={item.id} style={{ background: "white", borderRadius: 12, borderLeft: `5px solid ${color}`, padding: "10px 10px 8px", marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <div><strong style={{ fontSize: 13 }}>{item.title}</strong><div style={{ color: "#738078", fontSize: 12 }}>{vehicleName(item.vehicleId)}</div></div>
              <strong style={{ color, fontSize: 12 }}>{remaining >= 0 ? `${remaining}d` : "Vencido"}</strong>
            </div>
            <div style={{ display: "flex", gap: 5, marginTop: 8 }}>
              <button onClick={() => renew(item.id)}>Renovado</button>
              <button onClick={() => snooze(item.id, 3)}>Adiar 3d</button>
              <button onClick={() => snooze(item.id, 7)}>7d</button>
            </div>
          </article>
        );
      })}
      {!items.length && <p style={{ color: "#738078", fontSize: 13 }}>Nenhuma pendência no momento.</p>}
    </main>
  );
}
