export type DeadlineStatus = "em-dia" | "atencao" | "urgente" | "vencido";

export type DeadlineForCalculation = {
  id: string;
  dueDate: string;
  milestones: number[];
  snoozedUntil?: string | null;
  createdAt?: string;
  status?: "ativo" | "renovado" | "arquivado";
};

export type SentNotification = {
  deadlineId: string;
  dueDate: string;
  milestone: number;
  sentAt: string;
};

export const defaultMilestones: Record<string, number[]> = {
  licenciamento: [30, 15, 7, 1, 0],
  ipva: [30, 15, 7, 1, 0],
  seguro: [30, 15, 7, 1, 0],
  tag: [30, 7, 0],
  cnh: [90, 60, 30, 7],
  toxico: [90, 60, 30, 7],
  revisao: [15, 7],
  extintor: [30, 7],
  multa: [10, 3, 1, 0],
  outros: [30, 7, 0],
};

export function todayInSaoPaulo(now = new Date(), timeZone = "America/Sao_Paulo") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function daysRemaining(dueDate: string, today = todayInSaoPaulo()) {
  const toUtcDay = (value: string) => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };

  return Math.round((toUtcDay(dueDate) - toUtcDay(today)) / 86_400_000);
}

export function getDeadlineStatus(
  dueDate: string,
  milestones: number[],
  today = todayInSaoPaulo(),
) {
  const remaining = daysRemaining(dueDate, today);
  if (remaining < 0) return "vencido";
  if (remaining <= 7) return "urgente";
  const firstMilestone = Math.max(...milestones);
  if (remaining <= firstMilestone) return "atencao";
  return "em-dia";
}

export function effectiveMilestones(
  documentMilestones: number[] | undefined,
  typeMilestones: number[] | undefined,
  globalMilestones: number[] | undefined,
) {
  if (documentMilestones?.length) return documentMilestones;
  if (typeMilestones?.length) return typeMilestones;
  return globalMilestones?.length ? globalMilestones : [30, 15, 7, 1, 0];
}

export function decideNotifications(
  deadlines: DeadlineForCalculation[],
  today = todayInSaoPaulo(),
  sent: SentNotification[] = [],
  timeZone = "America/Sao_Paulo",
) {
  return deadlines.flatMap((deadline) => {
    if (deadline.status && deadline.status !== "ativo") return [];
    if (deadline.snoozedUntil && deadline.snoozedUntil > today) return [];

    const remaining = daysRemaining(deadline.dueDate, today);
    let milestone: number | null = null;

    if (remaining < 0) {
      milestone = -1;
    } else if (deadline.milestones.includes(remaining)) {
      milestone = remaining;
    } else if (
      deadline.createdAt &&
      todayInSaoPaulo(new Date(deadline.createdAt), timeZone) === today
    ) {
      milestone = deadline.milestones
        .filter((day) => day > remaining)
        .sort((a, b) => a - b)[0] ?? null;
    }

    if (milestone === null) return [];

    const alreadySent = sent.some(
      (item) =>
        item.deadlineId === deadline.id &&
        item.dueDate === deadline.dueDate &&
        item.milestone === milestone &&
        (milestone === -1
          ? todayInSaoPaulo(new Date(item.sentAt), timeZone) === today
          : true),
    );

    return alreadySent
      ? []
      : [{ deadlineId: deadline.id, dueDate: deadline.dueDate, milestone }];
  });
}

export function getKmStatus(currentKm: number, dueKm: number, warningKm = 1000) {
  if (currentKm >= dueKm) return "vencido";
  if (dueKm - currentKm <= 500) return "urgente";
  if (dueKm - currentKm <= warningKm) return "atencao";
  return "em-dia";
}
