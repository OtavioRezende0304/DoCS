"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase";
import { AppShell } from "@/components/app-shell";


type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

export default function SettingsPage() {
  const router = useRouter();
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [message, setMessage] = useState("");
  const [globalMilestones, setGlobalMilestones] = useState("30,15,7,1,0");
  const [emailEnabled, setEmailEnabled] = useState(false);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    const savedMilestones = localStorage.getItem("asc-global-milestones");
    const savedEmail = localStorage.getItem("asc-email-enabled");
    queueMicrotask(() => {
      if (savedMilestones) setGlobalMilestones(savedMilestones);
      if (savedEmail) setEmailEnabled(savedEmail === "true");
    });

    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      supabase.auth.getSession().then(async ({ data, error: sessionError }) => {
        if (sessionError || !data.session) return;
        const { data: preferences, error } = await supabase.from("users")
          .select("global_milestones,channels")
          .eq("id", data.session.user.id)
          .maybeSingle();
        if (error) {
          setMessage(`Não foi possível carregar as preferências: ${error.message}`);
          return;
        }
        if (!preferences) return;
        queueMicrotask(() => {
          if (preferences.global_milestones) setGlobalMilestones(preferences.global_milestones.join(","));
          setEmailEnabled(preferences.channels?.includes("email") ?? false);
        });
      });
    }
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  async function savePreferences() {
    localStorage.setItem("asc-global-milestones", globalMilestones);
    localStorage.setItem("asc-email-enabled", String(emailEnabled));
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        const milestones = globalMilestones
          .split(",")
          .map((value) => Number(value.trim()))
          .filter((value) => Number.isInteger(value) && value >= 0);
        const { error } = await supabase.from("users").update({
          global_milestones: milestones,
          channels: emailEnabled ? ["push", "email"] : ["push"],
        }).eq("id", data.session.user.id);
        if (error) {
          setMessage(`Não foi possível salvar as preferências: ${error.message}`);
          return;
        }
      }
    }
    setMessage("Preferências de avisos salvas.");
  }

  async function installApp() {
    if (!installPrompt) {
      setMessage("Use o menu Instalar app do Chrome/Edge ou Adicionar à Tela de Início.");
      return;
    }
    await installPrompt.prompt();
    await installPrompt.userChoice;
  }

  async function enablePush() {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setMessage("Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no ambiente do app e reinicie o servidor.");
      return;
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session) {
      setMessage("Faça login novamente antes de ativar as notificações.");
      return;
    }

    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!publicKey) {
      setMessage("Configure NEXT_PUBLIC_VAPID_PUBLIC_KEY para ativar o push.");
      return;
    }

    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setMessage("Este navegador não suporta notificações web.");
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setMessage("Permissão de notificação não concedida.");
      return;
    }

    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    const applicationServerKey = urlBase64ToUint8Array(publicKey);
    const currentApplicationServerKey = existing?.options.applicationServerKey;
    const currentKeyMatches = currentApplicationServerKey !== null
      && currentApplicationServerKey !== undefined
      && currentApplicationServerKey.byteLength === applicationServerKey.length
      && applicationServerKey.every((byte, index) =>
        byte === new Uint8Array(currentApplicationServerKey)[index]
      );
    if (existing && !currentKeyMatches && !await existing.unsubscribe()) {
      setMessage("Não foi possível renovar a assinatura antiga deste dispositivo.");
      return;
    }
    const subscription = existing && currentKeyMatches
      ? existing
      : await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });

    localStorage.setItem("asc-push-subscription", JSON.stringify(subscription));

    const userId = sessionData.session.user.id;
    const json = subscription.toJSON();
    const { error } = await supabase.from("push_subscriptions").upsert({
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: json.keys?.p256dh,
      auth: json.keys?.auth,
      device_name: navigator.userAgent,
      active: true,
    }, { onConflict: "user_id,endpoint" });
    if (error) {
      setMessage(`Não foi possível registrar este dispositivo: ${error.message}`);
      return;
    }

    setMessage("Notificações ativadas neste dispositivo.");
  }

  async function testPush() {
    const saved = localStorage.getItem("asc-push-subscription");
    if (!saved) {
      setMessage("Ative as notificações antes de enviar o teste.");
      return;
    }
    const response = await fetch("/api/push/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: saved,
    });
    const result = await response.json();
    setMessage(result.ok ? "Notificação de teste enviada." : result.error ?? "Falha ao testar notificação.");
  }

  async function exportData() {
    let vehicles = JSON.parse(localStorage.getItem("asc-vehicles") ?? "[]");
    let deadlines = JSON.parse(localStorage.getItem("asc-deadlines") ?? "[]");
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) {
        setMessage("Faça login novamente para exportar seus dados.");
        return;
      }
      const [{ data: remoteVehicles, error: vehiclesError }, { data: remoteDeadlines, error: deadlinesError }] = await Promise.all([
        supabase.from("vehicles").select("id,nickname,plate").eq("active", true),
        supabase.from("deadlines").select("vehicle_id,title,due_date,status,vehicle:vehicles(nickname,plate)").neq("status", "arquivado"),
      ]);
      if (vehiclesError || deadlinesError) {
        setMessage("Não foi possível exportar todos os dados do Supabase.");
        return;
      }
      vehicles = remoteVehicles ?? [];
      deadlines = (remoteDeadlines ?? []).map((item) => {
        const vehicle = Array.isArray(item.vehicle) ? item.vehicle[0] : item.vehicle;
        return {
          vehicleId: item.vehicle_id,
          vehicle: vehicle?.nickname ?? "",
          plate: vehicle?.plate ?? "",
          title: item.title ?? "",
          dueDate: item.due_date ?? "",
          status: item.status,
        };
      });
    }
    const rows: string[][] = [
      ["veiculo_id", "veiculo", "placa", "prazo", "vencimento", "status"],
      ...vehicles.map((vehicle: { id: string; nickname: string; plate: string }) =>
        [vehicle.id, vehicle.nickname, vehicle.plate, "", "", ""]
      ),
      ...deadlines.map((deadline: { vehicleId: string; vehicle?: string; plate?: string; title?: string; dueDate?: string; status: string }) =>
        [deadline.vehicleId, deadline.vehicle ?? "", deadline.plate ?? "", deadline.title ?? "", deadline.dueDate ?? "", deadline.status]
      ),
    ];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "vencimentos.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage("Dados exportados em CSV.");
  }

  async function deleteAccount() {
    if (!window.confirm("Excluir permanentemente sua conta e todos os dados?")) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setMessage("Esta ação exige o Supabase configurado.");
      return;
    }
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      setMessage("Faça login antes de excluir a conta.");
      return;
    }
    const response = await fetch("/api/account/delete", {
      method: "POST",
      headers: { Authorization: `Bearer ${data.session.access_token}` },
    });
    const result = await response.json();
    if (!response.ok) {
      setMessage(result.error);
      return;
    }
    await supabase.auth.signOut();
    router.replace("/login");
  }

  async function importCsv(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const [headerLine, ...lines] = text.split(/\r?\n/).filter(Boolean);
    const headers = headerLine.split(",").map((value) => value.trim());
    const importedVehicles = JSON.parse(localStorage.getItem("asc-vehicles") ?? "[]");
    const importedDeadlines = JSON.parse(localStorage.getItem("asc-deadlines") ?? "[]");

    for (const line of lines) {
      const values = line.split(",").map((value) => value.trim());
      const row = Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
      const vehicleId = row.vehicle_id || crypto.randomUUID();
      if (!importedVehicles.some((vehicle: { id: string }) => vehicle.id === vehicleId)) {
        importedVehicles.push({
          id: vehicleId,
          nickname: row.vehicle || "Veículo",
          plate: row.placa || "",
          type: row.tipo || "Outro",
        });
      }
      if (row.prazo && row.vencimento) {
        importedDeadlines.push({
          id: crypto.randomUUID(),
          vehicleId,
          title: row.prazo,
          type: "outros",
          dueDate: row.vencimento,
          milestones: [30, 15, 7, 1, 0],
          status: "ativo",
        });
      }
    }
    localStorage.setItem("asc-vehicles", JSON.stringify(importedVehicles));
    localStorage.setItem("asc-deadlines", JSON.stringify(importedDeadlines));
    setMessage("Planilha CSV importada.");
  }

  function exportCalendar() {
    const deadlines = JSON.parse(localStorage.getItem("asc-deadlines") ?? "[]") as Array<{
      title: string;
      dueDate: string;
    }>;
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ASC//Vencimentos//PT-BR",
    ];
    for (const deadline of deadlines) {
      const stamp = deadline.dueDate.replaceAll("-", "");
      lines.push(
        "BEGIN:VEVENT",
        `UID:${crypto.randomUUID()}@vencimentos`,
        `DTSTART;VALUE=DATE:${stamp}`,
        `DTEND;VALUE=DATE:${stamp}`,
        `SUMMARY:${deadline.title}`,
        "END:VEVENT",
      );
    }
    lines.push("END:VCALENDAR");
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "vencimentos.ics";
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage("Calendário .ics exportado.");
  }

  return (
    <AppShell>
    <main className="main" style={{ minHeight: "100vh" }}>
      <header className="topbar"><div><span className="muted">Conta e avisos</span><h1>Configurações</h1></div></header>
      <section className="panel" style={{ padding: 18 }}>
        <h2>Notificações</h2>
        <div className="grid-form" style={{ marginTop: 14 }}>
          <label className="field">Horário de envio (fixo)
            <input value="08:00 (horário de Brasília)" readOnly />
          </label>
          <label className="field">Fuso horário
            <input value="America/Sao_Paulo" readOnly />
          </label>
          <label className="field full">Marcos padrão globais
            <input value={globalMilestones} onChange={(event) => setGlobalMilestones(event.target.value)} />
          </label>
          <label className="field full" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={emailEnabled}
              onChange={(event) => setEmailEnabled(event.target.checked)}
              style={{ width: 16 }}
            />
            Receber resumo por e-mail como reserva
          </label>
        </div>
        <div className="modal-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
          <button className="primary" onClick={savePreferences}>Salvar preferências</button>
          <button className="primary" onClick={installApp}>Instalar app</button>
          <button className="primary" onClick={enablePush}>Ativar notificações</button>
          <button className="small-btn" onClick={testPush}>Testar notificação</button>
          <button className="small-btn" onClick={exportData}>Exportar dados CSV</button>
          <label className="small-btn" style={{ cursor: "pointer" }}>
            Importar CSV
            <input type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={importCsv} />
          </label>
          <button className="small-btn" onClick={exportCalendar}>Exportar calendário .ics</button>
          <button className="small-btn" style={{ color: "#b83a3a" }} onClick={deleteAccount}>Excluir conta</button>
        </div>
        {message && <p className="muted" role="status">{message}</p>}
      </section>
    </main>
    </AppShell>
  );
}
