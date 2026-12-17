import { describe, expect, it } from "vitest";
import { decideNotifications, defaultMilestones, daysRemaining, getDeadlineStatus, getKmStatus, todayInSaoPaulo } from "./deadlines";

describe("lógica de prazos", () => {
  it("usa o marco de 30 dias para tags de pedágio", () => {
    expect(defaultMilestones.tag).toEqual([30]);
  });

  it("envia no marco exato", () => {
    const result = decideNotifications(
      [{ id: "1", dueDate: "2026-12-23", milestones: [30, 15, 7, 1, 0] }],
      "2026-12-22",
    );
    expect(result).toEqual([{ deadlineId: "1", dueDate: "2026-12-23", milestone: 1 }]);
  });

  it("envia apenas o marco perdido mais próximo quando cadastrado hoje", () => {
    expect(decideNotifications(
      [{
        id: "1",
        dueDate: "2026-12-27",
        milestones: [30, 15, 7, 1, 0],
        createdAt: "2026-12-22T11:00:00Z",
      }],
      "2026-12-22",
    )).toEqual([{ deadlineId: "1", dueDate: "2026-12-27", milestone: 7 }]);
  });

  it("não repete a notificação de marco perdido no segundo processamento", () => {
    expect(decideNotifications(
      [{
        id: "1",
        dueDate: "2026-12-27",
        milestones: [30, 15, 7, 1, 0],
        createdAt: "2026-12-22T11:00:00Z",
      }],
      "2026-12-22",
      [{ deadlineId: "1", dueDate: "2026-12-27", milestone: 7, sentAt: "2026-12-22T11:00:00Z" }],
    )).toEqual([]);
  });

  it("não duplica avisos", () => {
    const result = decideNotifications(
      [{ id: "1", dueDate: "2026-12-23", milestones: [30, 15, 7, 1, 0] }],
      "2026-12-22",
      [{ deadlineId: "1", dueDate: "2026-12-23", milestone: 1, sentAt: "2026-12-22T12:00:00Z" }],
    );
    expect(result).toEqual([]);
  });

  it("suspende enquanto estiver na soneca", () => {
    expect(decideNotifications(
      [{ id: "1", dueDate: "2026-12-23", milestones: [30, 15, 7, 1, 0], snoozedUntil: "2026-12-25" }],
      "2026-12-22",
    )).toEqual([]);
  });

  it("gera lembrete diário para prazo vencido", () => {
    const result = decideNotifications(
      [{ id: "1", dueDate: "2026-12-20", milestones: [30, 15, 7, 1, 0] }],
      "2026-12-22",
    );
    expect(result).toEqual([{ deadlineId: "1", dueDate: "2026-12-20", milestone: -1 }]);
  });

  it("não envia lembrete vencido já enviado no mesmo dia", () => {
    expect(decideNotifications(
      [{ id: "1", dueDate: "2026-12-20", milestones: [30, 15, 7, 1, 0] }],
      "2026-12-22",
      [{ deadlineId: "1", dueDate: "2026-12-20", milestone: -1, sentAt: "2026-12-22T10:00:00Z" }],
    ).length).toBe(0);
  });

  it("compara lembretes diários vencidos no fuso local", () => {
    expect(decideNotifications(
      [{ id: "1", dueDate: "2026-12-20", milestones: [30, 15, 7, 1, 0] }],
      "2026-12-22",
      [{ deadlineId: "1", dueDate: "2026-12-20", milestone: -1, sentAt: "2026-12-23T02:00:00Z" }],
    )).toEqual([]);
  });

  it("calcula status verde, amarelo, laranja e vermelho", () => {
    expect(getDeadlineStatus("2027-01-20", [30, 15, 7, 1, 0], "2026-12-20")).toBe("em-dia");
    expect(getDeadlineStatus("2027-01-10", [30, 15, 7, 1, 0], "2026-12-20")).toBe("atencao");
    expect(getDeadlineStatus("2026-12-27", [30, 15, 7, 1, 0], "2026-12-20")).toBe("urgente");
    expect(getDeadlineStatus("2026-12-19", [30, 15, 7, 1, 0], "2026-12-20")).toBe("vencido");
  });

  it("calcula dias usando datas simples sem deslocar fuso", () => {
    expect(daysRemaining("2026-12-23", "2026-12-20")).toBe(3);
  });

  it("usa o dia atual de America/Sao_Paulo", () => {
    expect(todayInSaoPaulo(new Date("2026-12-16T02:30:00Z"))).toBe("2026-12-15");
  });

  it("calcula status por quilometragem", () => {
    expect(getKmStatus(12000, 12000)).toBe("vencido");
    expect(getKmStatus(11700, 12000)).toBe("urgente");
    expect(getKmStatus(11200, 12000)).toBe("atencao");
    expect(getKmStatus(10000, 12000)).toBe("em-dia");
  });
});
