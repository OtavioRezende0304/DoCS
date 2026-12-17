"use client";

import { FormEvent, useEffect, useState } from "react";
import { PDFDocument } from "pdf-lib";
import { AppShell } from "@/components/app-shell";
import { createSupabaseBrowserClient } from "@/lib/supabase";

type Vehicle = {
  id: string;
  nickname: string;
  plate: string;
};

type VehicleDocument = {
  id: string;
  vehicle_id: string;
  name: string;
  category: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
};

const categories: Record<string, string> = {
  crlv: "CRLV",
  seguro: "Seguro",
  ipva: "IPVA",
  licenciamento: "Licenciamento",
  revisao: "Revisão",
  multas: "Multas",
  outros: "Outros",
};

export default function DocumentsPage() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [documents, setDocuments] = useState<VehicleDocument[]>([]);
  const [vehicleId, setVehicleId] = useState("");
  const [category, setCategory] = useState("crlv");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [merging, setMerging] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadData() {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        setMessage("Configure o Supabase para guardar documentos.");
        return;
      }
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (!active) return;
      if (sessionError || !sessionData.session) {
        setMessage("Faça login novamente para acessar os documentos.");
        return;
      }

      const [{ data: remoteVehicles, error: vehiclesError }, { data: remoteDocuments, error: documentsError }] =
        await Promise.all([
          supabase.from("vehicles").select("id,nickname,plate").eq("active", true).order("nickname"),
          supabase.from("vehicle_documents").select("*").order("created_at", { ascending: false }),
        ]);
      if (!active) return;
      if (vehiclesError || documentsError) {
        setMessage("Não foi possível carregar os documentos. Execute a migração atualizada do Supabase.");
        return;
      }
      const loadedVehicles = (remoteVehicles ?? []).map((vehicle) => ({
        id: vehicle.id,
        nickname: vehicle.nickname,
        plate: vehicle.plate ?? "",
      }));
      setVehicles(loadedVehicles);
      setVehicleId((current) => current || loadedVehicles[0]?.id || "");
      setDocuments(remoteDocuments ?? []);
    }

    void loadData();
    return () => {
      active = false;
    };
  }, []);

  async function uploadDocuments(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!vehicleId || selectedFiles.length === 0) {
      setMessage("Selecione um veículo e pelo menos um documento.");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session) {
      setMessage("Sua sessão expirou. Entre novamente.");
      return;
    }

    setUploading(true);
    setMessage("");
    for (const file of selectedFiles) {
      const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "-");
      const storagePath = `${sessionData.session.user.id}/${vehicleId}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage
        .from("deadline-attachments")
        .upload(storagePath, file, { upsert: false, contentType: file.type });
      if (uploadError) {
        setMessage(`Não foi possível enviar ${file.name}: ${uploadError.message}`);
        setUploading(false);
        return;
      }

      const { data: inserted, error: insertError } = await supabase
        .from("vehicle_documents")
        .insert({
          user_id: sessionData.session.user.id,
          vehicle_id: vehicleId,
          name: file.name,
          category,
          storage_path: storagePath,
          mime_type: file.type,
          size_bytes: file.size,
        })
        .select("*")
        .single();
      if (insertError) {
        await supabase.storage.from("deadline-attachments").remove([storagePath]);
        setMessage(`Não foi possível registrar ${file.name}: ${insertError.message}`);
        setUploading(false);
        return;
      }
      setDocuments((current) => [inserted, ...current]);
    }
    setSelectedFiles([]);
    setUploading(false);
    setMessage("Documentos enviados.");
  }

  async function mergeDocuments() {
    if (!vehicleId) {
      setMessage("Selecione um veículo.");
      return;
    }
    const vehicleDocuments = documents.filter((document) => document.vehicle_id === vehicleId);
    if (vehicleDocuments.length === 0) {
      setMessage("Este veículo ainda não possui documentos.");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setMerging(true);
    setMessage("");

    try {
      const merged = await PDFDocument.create();
      for (const document of vehicleDocuments) {
        const { data, error } = await supabase.storage
          .from("deadline-attachments")
          .createSignedUrl(document.storage_path, 60);
        if (error || !data?.signedUrl) throw new Error(`Não foi possível abrir ${document.name}.`);

        const response = await fetch(data.signedUrl);
        if (!response.ok) throw new Error(`Não foi possível baixar ${document.name}.`);
        const bytes = await response.arrayBuffer();

        if (document.mime_type === "application/pdf") {
          const source = await PDFDocument.load(bytes);
          const copiedPages = await merged.copyPages(source, source.getPageIndices());
          copiedPages.forEach((page) => merged.addPage(page));
        } else if (document.mime_type.startsWith("image/")) {
          const image = document.mime_type === "image/png"
            ? await merged.embedPng(bytes)
            : await merged.embedJpg(bytes);
          const page = merged.addPage();
          const margin = 36;
          const scale = Math.min(
            (page.getWidth() - margin * 2) / image.width,
            (page.getHeight() - margin * 2) / image.height,
          );
          const width = image.width * scale;
          const height = image.height * scale;
          page.drawImage(image, {
            x: (page.getWidth() - width) / 2,
            y: (page.getHeight() - height) / 2,
            width,
            height,
          });
        } else {
          throw new Error(`${document.name} não é PDF ou imagem JPG/PNG.`);
        }
      }

      const vehicle = vehicles.find((item) => item.id === vehicleId);
      const blob = new Blob([new Uint8Array(await merged.save())], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `documentos-${vehicle?.plate || vehicle?.nickname || "veiculo"}.pdf`
        .replace(/[^a-zA-Z0-9_.-]/g, "-");
      anchor.click();
      URL.revokeObjectURL(url);
      setMessage("PDF único criado e baixado.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível montar o PDF.");
    } finally {
      setMerging(false);
    }
  }

  async function removeDocument(document: VehicleDocument) {
    if (!window.confirm(`Excluir ${document.name}?`)) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const { error: storageError } = await supabase.storage
      .from("deadline-attachments")
      .remove([document.storage_path]);
    if (storageError) {
      setMessage(`Não foi possível excluir o arquivo: ${storageError.message}`);
      return;
    }
    const { error: databaseError } = await supabase
      .from("vehicle_documents")
      .delete()
      .eq("id", document.id);
    if (databaseError) {
      setMessage(`O arquivo foi removido, mas o registro não: ${databaseError.message}`);
      return;
    }
    setDocuments((current) => current.filter((item) => item.id !== document.id));
    setMessage("Documento excluído.");
  }

  const vehicleDocuments = documents.filter((document) => document.vehicle_id === vehicleId);

  return (
    <AppShell>
      <main className="main" style={{ minHeight: "100vh" }}>
        <header className="topbar">
          <div><span className="muted">Arquivos por veículo</span><h1>Documentos</h1></div>
          <button className="primary" onClick={mergeDocuments} disabled={merging}>
            {merging ? "Montando PDF..." : "Gerar PDF único"}
          </button>
        </header>

        <section className="panel" style={{ padding: 18, marginBottom: 18 }}>
          <h2>Enviar documentos</h2>
          <form className="grid-form" style={{ marginTop: 14 }} onSubmit={uploadDocuments}>
            <label className="field">Veículo
              <select value={vehicleId} onChange={(event) => setVehicleId(event.target.value)} required>
                <option value="">Selecione</option>
                {vehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.nickname}{vehicle.plate ? ` · ${vehicle.plate}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">Categoria
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                {Object.entries(categories).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="field full">Arquivos PDF, JPG ou PNG
              <input
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(event) => setSelectedFiles(Array.from(event.target.files ?? []))}
              />
            </label>
            <div className="modal-actions" style={{ gridColumn: "1 / -1", marginTop: 0 }}>
              <button className="primary" type="submit" disabled={uploading}>
                {uploading ? "Enviando..." : "Enviar documentos"}
              </button>
            </div>
          </form>
        </section>

        {message && <p className="muted" role="status" style={{ marginBottom: 12 }}>{message}</p>}

        <section className="panel">
          <div className="panel-head"><h2>Arquivos do veículo</h2></div>
          {!vehicleDocuments.length && (
            <p className="muted" style={{ padding: 18 }}>Nenhum documento enviado.</p>
          )}
          {vehicleDocuments.map((document) => (
            <div className="deadline-row" key={document.id} style={{ gridTemplateColumns: "1fr auto auto" }}>
              <div className="deadline-name">
                <strong>{document.name}</strong>
                <span>{categories[document.category] ?? "Outros"} · {(document.size_bytes / 1024 / 1024).toFixed(2)} MB</span>
              </div>
              <span className="muted">{new Date(document.created_at).toLocaleDateString("pt-BR")}</span>
              <button className="small-btn" type="button" onClick={() => removeDocument(document)}>Excluir</button>
            </div>
          ))}
        </section>
      </main>
    </AppShell>
  );
}
