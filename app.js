(() => {
  const TZ = "America/Sao_Paulo";
  const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const WEEKDAYS_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const OPEN_DAYS = new Set([1, 2, 3, 4, 5, 6]);
  const WINDOWS = [
    { start: hm("08:30"), end: hm("11:30") },
    { start: hm("14:00"), end: hm("18:00") },
  ];
  const SLOT = 30;
  const COLORS = ["#10b981", "#ef4444", "#2563eb", "#8b5cf6", "#f59e0b", "#06b6d4", "#ec4899", "#14b8a6"];
  const SETTINGS_KEY = "seiko-carro-som-settings";
  const PAY_KEY = "seiko-carro-som-pagamentos";
  const DISC_KEY = "seiko-carro-som-descontos";
  const CLIENTS_KEY = "seiko-carro-som-clientes";
  const CLIENT_SWATCHES = ["#10b981", "#ef4444", "#2563eb", "#8b5cf6", "#f59e0b", "#06b6d4", "#ec4899", "#14b8a6", "#6366f1", "#84cc16"];
  const DEFAULT_RATE = 50;

  const $ = (id) => document.getElementById(id);
  const calendarEl = $("calendar");
  const logEl = $("log");
  const cmd = $("cmd");
  const periodTitle = $("periodTitle");
  const dlg = $("editDlg");
  const editForm = $("editForm");
  const editErr = $("editErr");
  const serieHint = $("serieHint");

  let view = "semana";
  let cursor = startOfDay(now());
  let pending = null;
  let db;
  let settings = loadSettings();
  let payments = loadPayments();
  let clients = loadClients();
  let editingClient = null;
  let onClientSavedCallback = null;
  let discounts = [];
  persistDiscounts();
  let payTarget = null;
  let discTarget = null;
  let dashRange = "semana";
  let dashMonth = null;
  let histCliente = "";
  let histPago = "todos";
  let pagoEditing = false;
  let addWaitName = false;
  const addState = { cliente: "", clientObj: null, month: startOfDay(now()), days: new Set(), step: "cliente", presetStart: null };
  const CMD_PLACEHOLDER = "Ex.: Coloca Maria segunda, quarta e sexta às 9h, 1 hora cada dia";

  function hm(s) {
    const [h, m] = s.split(":").map(Number);
    return h * 60 + m;
  }
  function pad(n) {
    return String(n).padStart(2, "0");
  }
  function now() {
    return new Date();
  }
  function startOfDay(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }
  function addDays(d, n) {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  }
  function isoDate(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function fromIso(s) {
    const [y, m, da] = s.split("-").map(Number);
    return new Date(y, m - 1, da);
  }
  function minutesToHHMM(min) {
    return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  }
  function fmtLong(d) {
    return d.toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: TZ,
    });
  }
  function weekday(d) {
    return d.getDay();
  }
  function isOpenDay(d) {
    return OPEN_DAYS.has(weekday(d));
  }
  function colorFor(name) {
    const matched = findClientByName(name);
    if (matched && matched.cor) return matched.cor;
    const norm = (name || "").toLowerCase().trim();
    if (norm.includes("mearim") || norm.includes("mearin")) return "#10b981"; // Verde vibrante
    if (norm.includes("mulek")) return "#ef4444"; // Vermelho vibrante
    if (norm.includes("claudio") || norm.includes("cunha")) return "#2563eb"; // Azul vibrante
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return COLORS[h % COLORS.length];
  }
  function iconForClient(name) {
    const norm = (name || "").toLowerCase().trim();
    if (norm.includes("moto") || norm.includes("mearim") || norm.includes("mearin")) return "🏍️";
    if (norm.includes("carro") || norm.includes("mulek") || norm.includes("auto")) return "🚗";
    if (norm.includes("claudio") || norm.includes("cunha") || norm.includes("joao") || norm.includes("maria")) return "👤";
    return "📢";
  }
  function uid() {
    return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random();
  }
  function clampDur(min) {
    const n = Math.round(min / SLOT) * SLOT;
    return Math.max(SLOT, n);
  }
  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      const v = Number(s.valorHora);
      return { valorHora: Number.isFinite(v) && v >= 0 ? v : DEFAULT_RATE };
    } catch {
      return { valorHora: DEFAULT_RATE };
    }
  }
  function persistSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    const hint = $("rateHint");
    if (hint) hint.textContent = money(settings.valorHora) + "/h";
  }
  function loadPayments() {
    try {
      const raw = JSON.parse(localStorage.getItem(PAY_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.map(normalizePayment).filter(Boolean);
    } catch {
      return [];
    }
  }
  function normalizePayment(p) {
    if (!p || !String(p.cliente || "").trim() || !/^\d{4}-\d{2}-\d{2}$/.test(String(p.data || ""))) return null;
    const valor = round2(p.valor);
    if (!(valor > 0)) return null;
    return {
      id: String(p.id || uid()),
      cliente: String(p.cliente).trim(),
      data: String(p.data),
      valor,
      createdAt: p.createdAt || new Date().toISOString(),
    };
  }
  function persistPayments() {
    localStorage.setItem(PAY_KEY, JSON.stringify(payments));
    pushFinance();
  }
  function normalizeClient(raw) {
    if (!raw || !String(raw.nome || "").trim()) return null;
    const valorHora = Number(raw.valor_hora);
    const descontoHora = Number(raw.desconto_hora);
    return {
      id: String(raw.id || uid()),
      nome: String(raw.nome).trim(),
      whatsapp: String(raw.whatsapp || "").trim(),
      cor: String(raw.cor || "").trim() || "#10b981",
      valor_hora: Number.isFinite(valorHora) && valorHora >= 0 ? round2(valorHora) : DEFAULT_RATE,
      desconto_hora: Number.isFinite(descontoHora) && descontoHora >= 0 ? round2(descontoHora) : 0,
      ativo: raw.ativo !== false,
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || new Date().toISOString(),
    };
  }
  function loadClients() {
    try {
      const raw = JSON.parse(localStorage.getItem(CLIENTS_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.map(normalizeClient).filter(Boolean);
    } catch {
      return [];
    }
  }
  function persistClientsLocal() {
    localStorage.setItem(CLIENTS_KEY, JSON.stringify(clients));
  }
  function activeClients() {
    return clients.filter((c) => c.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }
  function findClientByName(name) {
    const key = clientKey(name);
    if (!key) return null;
    return clients.find((c) => c.ativo !== false && clientKey(c.nome) === key)
      || clients.find((c) => clientKey(c.nome) === key)
      || null;
  }
  function clientRateInfo(client) {
    const baseRate = Number.isFinite(settings.valorHora) ? settings.valorHora : DEFAULT_RATE;
    if (!client) return { valorHora: baseRate, descontoHora: 0, horaFica: baseRate, effectiveDescHora: 0 };
    const valorHora = Number.isFinite(Number(client.valor_hora)) ? round2(client.valor_hora) : baseRate;
    const descontoHora = Math.max(0, round2(Number(client.desconto_hora) || 0));
    const horaFica = Math.max(0, round2(valorHora - descontoHora));
    const effectiveDescHora = Math.max(0, round2(baseRate - horaFica));
    return { valorHora, descontoHora, horaFica, effectiveDescHora };
  }
  function clientEffectiveDiscount(client) {
    return clientRateInfo(client).effectiveDescHora;
  }
  const clientsStore = {
    async pull() {
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/clientes?select=*&order=nome.asc`, {
          headers: SUPABASE_HEADERS,
          cache: "no-store",
        });
        if (!res.ok) return false;
        const rows = await res.json();
        if (!Array.isArray(rows)) return false;
        clients = rows.map(normalizeClient).filter(Boolean);
        persistClientsLocal();
        return true;
      } catch (e) {
        console.warn("Supabase pull clientes:", e);
        return false;
      }
    },
    async save(data, isUpdate = false) {
      const nowIso = new Date().toISOString();
      const normalized = normalizeClient({
        ...data,
        id: data.id || uid(),
        createdAt: data.createdAt || nowIso,
        updatedAt: nowIso,
      });
      if (!normalized) throw new Error("Informe o nome do cliente.");
      const dup = clients.find((c) => c.id !== normalized.id && clientKey(c.nome) === clientKey(normalized.nome));
      if (dup) throw new Error(`Já existe um cliente chamado "${dup.nome}".`);

      const url = isUpdate
        ? `${SUPABASE_URL}/rest/v1/clientes?id=eq.${encodeURIComponent(normalized.id)}`
        : `${SUPABASE_URL}/rest/v1/clientes`;
      const method = isUpdate ? "PATCH" : "POST";
      const payload = isUpdate
        ? {
            nome: normalized.nome,
            whatsapp: normalized.whatsapp,
            cor: normalized.cor,
            valor_hora: normalized.valor_hora,
            desconto_hora: normalized.desconto_hora,
            ativo: normalized.ativo,
            updatedAt: normalized.updatedAt,
          }
        : normalized;
      let res;
      try {
        res = await cloudSend("cli:" + normalized.id, () => fetch(url, {
          method,
          headers: { ...SUPABASE_HEADERS, Prefer: "return=representation" },
          body: JSON.stringify(payload),
        }), true, () => clientsStore.save(data, isUpdate).catch(() => {}));
      } catch (e) {
        const r = e && e.res;
        if (r) {
          const txt = await r.text().catch(() => "");
          if (txt.includes("duplicate") || r.status === 409) {
            throw new Error("Já existe um cliente com esse nome.");
          }
        }
        throw new Error("Não foi possível salvar o cliente na nuvem.");
      }
      if (!res || !res.ok) {
        throw new Error("Não foi possível salvar o cliente na nuvem.");
      }
      const savedRows = await res.json().catch(() => []);
      const saved = normalizeClient(Array.isArray(savedRows) && savedRows[0] ? savedRows[0] : normalized) || normalized;
      const idx = clients.findIndex((c) => c.id === saved.id);
      if (idx >= 0) clients[idx] = saved;
      else clients.push(saved);
      persistClientsLocal();
      return saved;
    },
    async remove(id) {
      let res;
      try {
        res = await cloudSend("cli-del:" + id, () => fetch(`${SUPABASE_URL}/rest/v1/clientes?id=eq.${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers: SUPABASE_HEADERS,
        }), true, () => clientsStore.remove(id).catch(() => {}));
      } catch (e) {
        throw new Error("Não foi possível excluir o cliente na nuvem.");
      }
      if (!res || !res.ok) throw new Error("Não foi possível excluir o cliente na nuvem.");
      clients = clients.filter((c) => c.id !== id);
      persistClientsLocal();
    },
  };

  const DIEGO_RATE = 10;
  const DIEGO_START_DATE = "2026-12-07";
  const DIEGO_LOCAL_KEY = "agenda-carro-som-acertos-diego";
  let diegoPaying = false;

  function normalizeDiegoSettlement(raw) {
    if (!raw || typeof raw !== "object") return null;
    const ids = Array.isArray(raw.agendamentoIds)
      ? raw.agendamentoIds.map((x) => String(x)).filter(Boolean)
      : [];
    const horas = round2(Number(raw.horas) || 0);
    const valor_hora = round2(Number(raw.valor_hora) || DIEGO_RATE);
    const valor_total = round2(Number(raw.valor_total) || round2(horas * valor_hora));
    return {
      id: String(raw.id || uid()),
      createdAt: raw.createdAt || new Date().toISOString(),
      horas,
      valor_hora,
      valor_total,
      agendamentoIds: ids,
      pagoEm: String(raw.pagoEm || isoDate(startOfDay(now()))).slice(0, 10),
    };
  }
  function loadDiegoLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem(DIEGO_LOCAL_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.map(normalizeDiegoSettlement).filter(Boolean);
    } catch {
      return [];
    }
  }
  let diegoSettlements = loadDiegoLocal();
  function persistDiegoLocal() {
    try {
      localStorage.setItem(DIEGO_LOCAL_KEY, JSON.stringify(diegoSettlements));
    } catch { /* ignore */ }
  }
  const diegoStore = {
    async pull() {
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/acertos_diego?select=*&order=createdAt.desc`, {
          headers: SUPABASE_HEADERS,
          cache: "no-store",
        });
        if (!res.ok) return false;
        const rows = await res.json();
        if (!Array.isArray(rows)) return false;
        diegoSettlements = rows.map(normalizeDiegoSettlement).filter(Boolean);
        persistDiegoLocal();
        return true;
      } catch (e) {
        console.warn("Supabase pull acertos_diego:", e);
        return false;
      }
    },
    async create(data) {
      const payload = normalizeDiegoSettlement({
        ...data,
        id: data.id || uid(),
        createdAt: data.createdAt || new Date().toISOString(),
      });
      if (!payload || !payload.agendamentoIds.length) {
        throw new Error("Nada pendente para acertar.");
      }
      const res = await cloudSend("diego:" + payload.id, () => fetch(`${SUPABASE_URL}/rest/v1/acertos_diego`, {
        method: "POST",
        headers: { ...SUPABASE_HEADERS, Prefer: "return=representation" },
        body: JSON.stringify(payload),
      }), true);
      if (!res || !res.ok) {
        throw new Error("Não salvou o acerto, tente de novo.");
      }
      const savedRows = await res.json().catch(() => []);
      const saved = normalizeDiegoSettlement(Array.isArray(savedRows) && savedRows[0] ? savedRows[0] : payload) || payload;
      diegoSettlements = [saved, ...diegoSettlements.filter((x) => x.id !== saved.id)];
      persistDiegoLocal();
      return saved;
    },
  };
  function fmtHoursNum(h) {
    const val = round2(Number(h) || 0);
    return String(val).replace(".", ",") + "h";
  }
  function currentWeekSaturdayIso() {
    const mon = mondayOf(startOfDay(now()));
    return isoDate(addDays(mon, 5));
  }
  function formatWeekRangeLabel(monIso) {
    const mon = fromIso(monIso);
    const sat = addDays(mon, 5);
    const d1 = pad(mon.getDate());
    const m1 = pad(mon.getMonth() + 1);
    const d2 = pad(sat.getDate());
    const m2 = pad(sat.getMonth() + 1);
    return mon.getMonth() === sat.getMonth()
      ? `Semana ${d1} a ${d2}/${m2}`
      : `Semana ${d1}/${m1} a ${d2}/${m2}`;
  }
  function computeDiegoState(list, settlements = diegoSettlements, opts = {}) {
    const startDate = opts.startDate || DIEGO_START_DATE;
    const endDate = opts.endDate || currentWeekSaturdayIso();
    const paidIds = new Set();
    for (const s of settlements || []) {
      if (!s || !Array.isArray(s.agendamentoIds)) continue;
      for (const id of s.agendamentoIds) paidIds.add(String(id));
    }
    const pendingItems = (list || [])
      .filter((x) => x && x.status === "ativo" && x.id !== STATE_ID)
      .filter((x) => x.data >= startDate && x.data <= endDate)
      .filter((x) => !paidIds.has(String(x.id)))
      .sort((a, b) => a.data.localeCompare(b.data) || a.inicioMin - b.inicioMin);

    const byWeek = new Map();
    let totalMin = 0;
    for (const item of pendingItems) {
      const mins = Number(item.duracaoMin) || 0;
      totalMin += mins;
      const monIso = isoDate(mondayOf(fromIso(item.data)));
      if (!byWeek.has(monIso)) {
        byWeek.set(monIso, {
          monIso,
          label: formatWeekRangeLabel(monIso),
          min: 0,
          horas: 0,
          reais: 0,
          items: [],
        });
      }
      const wk = byWeek.get(monIso);
      wk.min += mins;
      wk.items.push(item);
    }
    const weeks = [...byWeek.values()]
      .sort((a, b) => a.monIso.localeCompare(b.monIso))
      .map((wk) => {
        const horas = round2(wk.min / 60);
        return { ...wk, horas, reais: round2(horas * DIEGO_RATE) };
      });
    const totalHours = round2(totalMin / 60);
    const totalReais = round2(totalHours * DIEGO_RATE);
    const agendamentoIds = pendingItems.map((x) => String(x.id));
    return {
      pendingItems,
      weeks,
      totalMin,
      totalHours,
      totalReais,
      agendamentoIds,
      startDate,
      endDate,
    };
  }
  function loadDiscounts() {
    try {
      const raw = JSON.parse(localStorage.getItem(DISC_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.map(normalizePayment).filter(Boolean);
    } catch {
      return [];
    }
  }
  function persistDiscounts() {
    localStorage.setItem(DISC_KEY, JSON.stringify(discounts));
  }
  function money(n) {
    return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }
  function fmtHours(min) {
    const h = (Number(min) || 0) / 60;
    return String(h).replace(".", ",") + "h";
  }
  function withFinance(item) {
    const desconto = Number(item.desconto);
    const descontoHora = Number(item.descontoHora);
    return {
      ...item,
      desconto: Number.isFinite(desconto) && desconto > 0 ? round2(desconto) : 0,
      descontoHora: Number.isFinite(descontoHora) && descontoHora > 0 ? round2(descontoHora) : 0,
      pago: item.pago === true,
    };
  }
  function figures(item, rate = settings.valorHora) {
    const horas = (item.duracaoMin || 0) / 60;
    const bruto = round2(horas * rate);
    const descFixo = Math.max(0, Number(item.desconto) || 0);
    let descHora = Math.max(0, Number(item.descontoHora) || 0);
    if (descHora > rate) descHora = 0;
    const desconto = Math.min(bruto, round2(descFixo + horas * descHora));
    const total = Math.max(0, round2(bruto - desconto));
    return {
      horas,
      bruto,
      desconto,
      total,
      recebido: item.pago ? total : 0,
      pendente: item.pago ? 0 : total,
    };
  }

  function inWindows(start, end) {
    return WINDOWS.some((w) => start >= w.start && end <= w.end);
  }
  function windowsOn(date) {
    if (!isOpenDay(date)) return [];
    return WINDOWS.map((w) => ({ ...w }));
  }
  function slotsOfDay() {
    const out = [];
    for (const w of WINDOWS) {
      for (let t = w.start; t < w.end; t += SLOT) out.push(t);
    }
    return out;
  }
  function overlap(a0, a1, b0, b1) {
    return a0 < b1 && b0 < a1;
  }

  const SUPABASE_URL = "https://mnxunivgnkavaozsujqb.supabase.co";
  const SUPABASE_KEY = "sb_publishable_KycpGuWzivMP2Wnrzudgeg_uApYV1fq";
  const SUPABASE_HEADERS = {
    "apikey": SUPABASE_KEY,
    "Authorization": "Bearer " + SUPABASE_KEY,
    "Content-Type": "application/json",
  };
  const STATE_ID = "00000000-0000-4000-8000-0000000000a1";
  const FINANCE_STAMP = "seiko-carro-som-finance-stamp";
  const SYNC_MARK = "seiko-carro-som-cloud-mark";

  // Sinal de "salvo na nuvem": verde só depois que o Supabase confirma.
  let syncState = "saving";
  let syncPending = 0;
  const syncRetry = new Map();
  function setSync(state) {
    syncState = state;
    const el = $("syncState");
    if (!el) return;
    el.dataset.state = state;
    if (state === "saving") el.textContent = "Salvando...";
    else if (state === "saved") el.textContent = "Salvo ✓ " + syncClock();
    else el.textContent = "Sem internet — não salvou";
  }
  function syncClock() {
    const d = now();
    return pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function syncOk() {
    syncPending = Math.max(0, syncPending - 1);
    if (syncPending === 0 && syncRetry.size === 0) setSync("saved");
  }
  function cloudSend(key, fetchThunk, strict, retryThunk) {
    syncPending++;
    setSync("saving");
    return fetchThunk().then((res) => {
      if (!res || !res.ok) {
        const err = new Error("HTTP " + ((res && res.status) || "?"));
        err.res = res;
        throw err;
      }
      syncOk();
      return res;
    }).catch((err) => {
      syncPending = Math.max(0, syncPending - 1);
      const status = (err && err.res && err.res.status) || 0;
      if (key && !(status >= 400 && status < 500)) syncRetry.set(key, retryThunk || fetchThunk);
      setSync("error");
      if (strict) throw err;
    });
  }
  async function flushSync() {
    if (syncPending > 0) return;
    if (!navigator.onLine) {
      if (syncState === "error" || syncRetry.size > 0) setSync("error");
      return;
    }
    if (syncRetry.size === 0) {
      if (syncState === "error") {
        cloudSend(null, () => fetch(`${SUPABASE_URL}/rest/v1/agendamentos?select=id&limit=1`, {
          headers: SUPABASE_HEADERS,
          cache: "no-store",
        }), false);
      }
      return;
    }
    const jobs = [...syncRetry.entries()];
    syncRetry.clear();
    for (const [key, thunk] of jobs) await cloudSend(key, thunk, false);
  }

  const store = {
    open() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open("seiko-carro-som", 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains("compromissos")) {
            const s = d.createObjectStore("compromissos", { keyPath: "id" });
            s.createIndex("data", "data");
            s.createIndex("serieId", "serieId");
            s.createIndex("status", "status");
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },
    tx(mode = "readonly") {
      return db.transaction("compromissos", mode).objectStore("compromissos");
    },
    all() {
      return new Promise((resolve, reject) => {
        const r = this.tx().getAll();
        r.onsuccess = () => resolve((r.result || []).map(withFinance));
        r.onerror = () => reject(r.error);
      });
    },
    putLocal(item) {
      return new Promise((resolve, reject) => {
        const r = this.tx("readwrite").put(item);
        r.onsuccess = () => resolve(item);
        r.onerror = () => reject(r.error);
      });
    },
    async put(item, opts = {}) {
      if (String(item.id || "").startsWith("a1b2c3d4")) {
        await this.del(item.id);
        return item;
      }
      const putThunk = () => fetch(`${SUPABASE_URL}/rest/v1/agendamentos`, {
        method: "POST",
        headers: { ...SUPABASE_HEADERS, "Prefer": "resolution=merge-duplicates" },
        body: JSON.stringify(item),
      });
      if (opts && opts.strict) {
        const self = this;
        await cloudSend("put:" + item.id, putThunk, true, () => self.put(item).catch(() => {}));
        await this.putLocal(item);
        return item;
      }
      await this.putLocal(item);
      cloudSend("put:" + item.id, putThunk, false).catch((e) => console.warn("Supabase put:", e));
      return item;
    },
    async del(id, opts = {}) {
      const delThunk = () => fetch(`${SUPABASE_URL}/rest/v1/agendamentos?id=eq.${id}`, {
        method: "DELETE",
        headers: SUPABASE_HEADERS,
      });
      if (opts && opts.strict) {
        const self = this;
        await cloudSend("del:" + id, delThunk, true, () => self.del(id).catch(() => {}));
      }
      await new Promise((resolve, reject) => {
        const r = this.tx("readwrite").delete(id);
        r.onsuccess = () => resolve();
        r.onerror = () => reject(r.error);
      });
      if (!opts || !opts.strict) {
        cloudSend("del:" + id, delThunk, false).catch((e) => console.warn("Supabase del:", e));
      }
    },
    async importAll(items, syncToCloud = false) {
      const existing = await this.all();
      const byId = new Map(existing.map((x) => [x.id, x]));
      for (const raw of items) {
        if (String(raw.id || "").startsWith("a1b2c3d4")) continue;
        const prev = byId.get(raw.id);
        if (prev && (raw.updatedAt || "") < (prev.updatedAt || "")) continue;
        const item = withFinance(raw);
        if (prev) {
          if (!("desconto" in raw)) item.desconto = prev.desconto;
          if (!("descontoHora" in raw)) item.descontoHora = prev.descontoHora;
          if (!("pago" in raw)) item.pago = prev.pago;
        }
        if (syncToCloud) {
          await this.put(item);
        } else {
          await this.putLocal(item);
        }
      }
    },
    async replaceAll(items) {
      const existing = await this.all();
      const keep = new Set(items.map((x) => x.id));
      for (const old of existing) {
        if (keep.has(old.id)) continue;
        await new Promise((resolve, reject) => {
          const r = this.tx("readwrite").delete(old.id);
          r.onsuccess = () => resolve();
          r.onerror = () => reject(r.error);
        });
      }
      for (const raw of items) await this.putLocal(withFinance(raw));
    },
    async pullCloud() {
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/agendamentos?select=*`, {
          headers: SUPABASE_HEADERS,
          cache: "no-store",
        });
        if (!res.ok) return false;
        const cloudItems = await res.json();
        if (!Array.isArray(cloudItems)) return false;

        const state = cloudItems.find((x) => x.id === STATE_ID);
        let appts = cloudItems.filter((x) => x.id !== STATE_ID);
        const copias = appts.filter((x) => String(x.id || "").startsWith("a1b2c3d4"));
        if (copias.length) {
          appts = appts.filter((x) => !String(x.id || "").startsWith("a1b2c3d4"));
          const ids = copias.map((x) => x.id).join(",");
          fetch(`${SUPABASE_URL}/rest/v1/agendamentos?id=in.(${ids})`, {
            method: "DELETE",
            headers: SUPABASE_HEADERS,
          }).catch((e) => console.warn("Supabase cópia:", e));
        }
        const mark = localStorage.getItem(SYNC_MARK) || "";
        // Sem marca anterior a nuvem manda: o celular não devolve agenda velha.
        if (mark) {
          const localItems = (await this.all()).filter((x) => x.id !== STATE_ID);
          const cloudMap = new Map(appts.map((x) => [x.id, x]));
          const pending = [];
          for (const local of localItems) {
            const cloud = cloudMap.get(local.id);
            if (String(local.id || "").startsWith("a1b2c3d4")) continue;
            if (stampMs(local.updatedAt) > stampMs(mark) && (!cloud || stampMs(local.updatedAt) > stampMs(cloud.updatedAt))) {
              pending.push(local);
            }
          }
          if (pending.length) {
            await cloudSend("pull-push", () => fetch(`${SUPABASE_URL}/rest/v1/agendamentos`, {
              method: "POST",
              headers: { ...SUPABASE_HEADERS, Prefer: "resolution=merge-duplicates" },
              body: JSON.stringify(pending),
            }), true);
            for (const item of pending) {
              const i = appts.findIndex((x) => x.id === item.id);
              if (i >= 0) appts[i] = item;
              else appts.push(item);
            }
          }
          const localIds = new Set(localItems.map((x) => x.id));
          const dropped = appts.filter((x) => !localIds.has(x.id) && stampMs(x.updatedAt) <= stampMs(mark));
          appts = appts.filter((x) => localIds.has(x.id) || stampMs(x.updatedAt) > stampMs(mark));
          for (const item of pending) if (!appts.some((x) => x.id === item.id)) appts.push(item);
          for (const item of dropped) {
            fetch(`${SUPABASE_URL}/rest/v1/agendamentos?id=eq.${item.id}`, {
              method: "DELETE",
              headers: SUPABASE_HEADERS,
            }).catch((e) => console.warn("Supabase del remoto:", e));
          }
        }

        await this.replaceAll(appts);
        await syncFinance(state);
        localStorage.setItem(SYNC_MARK, new Date().toISOString());
        return true;
      } catch (e) {
        console.warn("Supabase pullCloud:", e);
      }
      return false;
    },
  };

  function stampMs(s) {
    const t = Date.parse(s || "");
    return Number.isFinite(t) ? t : 0;
  }
  function applyFinance(row) {
    let data;
    try {
      data = JSON.parse(row.observacoes || "");
    } catch {
      return;
    }
    if (typeof data.valorHora === "number" && data.valorHora >= 0) settings.valorHora = data.valorHora;
    if (Array.isArray(data.payments)) payments = data.payments.map(normalizePayment).filter(Boolean);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    localStorage.setItem(PAY_KEY, JSON.stringify(payments));
    localStorage.setItem(FINANCE_STAMP, row.updatedAt || new Date().toISOString());
    const hint = $("rateHint");
    if (hint) hint.textContent = money(settings.valorHora) + "/h";
    const rateEl = $("valorHora");
    if (rateEl) rateEl.value = String(settings.valorHora);
  }
  async function syncFinance(row) {
    const remote = row ? stampMs(row.updatedAt) : 0;
    const local = stampMs(localStorage.getItem(FINANCE_STAMP) || "");
    if (row && remote >= local) applyFinance(row);
    else if (!row && payments.length) await pushFinance();
    else if (row && local > remote) await pushFinance();
  }
  function pushFinance() {
    const updatedAt = new Date().toISOString();
    localStorage.setItem(FINANCE_STAMP, updatedAt);
    const row = {
      id: STATE_ID,
      serieId: STATE_ID,
      cliente: "sistema",
      servico: "sistema",
      data: "1970-01-01",
      inicioMin: 0,
      duracaoMin: 30,
      observacoes: JSON.stringify({ valorHora: settings.valorHora, payments }),
      desconto: 0,
      descontoHora: 0,
      pago: false,
      status: "cancelado",
      createdAt: updatedAt,
      updatedAt,
    };
    return cloudSend("finance", () => fetch(`${SUPABASE_URL}/rest/v1/agendamentos`, {
      method: "POST",
      headers: { ...SUPABASE_HEADERS, Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify(row),
    }), false, () => pushFinance()).catch((e) => console.warn("Supabase financeiro:", e));
  }

  function active(list) {
    return list.filter((x) => x.status === "ativo" && x.id !== STATE_ID);
  }
  function onDate(list, iso) {
    return active(list).filter((x) => x.data === iso).sort((a, b) => a.inicioMin - b.inicioMin);
  }
  function conflicts(list, { data, inicioMin, duracaoMin, ignoreId, ignoreSerie }) {
    const end = inicioMin + duracaoMin;
    return onDate(list, data).filter((x) => {
      if (ignoreId && x.id === ignoreId) return false;
      if (ignoreSerie && x.serieId && x.serieId === ignoreSerie) return false;
      return overlap(inicioMin, end, x.inicioMin, x.inicioMin + x.duracaoMin);
    });
  }
  function sameClient(a, b) {
    return stripAccents(String(a || "").toLowerCase()) === stripAccents(String(b || "").toLowerCase());
  }
  function freeRanges(list, data, duracaoMin) {
    const need = duracaoMin || SLOT;
    const wins = windowsOn(fromIso(data));
    const busy = onDate(list, data);
    const ranges = [];
    for (const w of wins) {
      let t = w.start;
      while (t < w.end) {
        const hit = busy.find((x) => overlap(t, t + SLOT, x.inicioMin, x.inicioMin + x.duracaoMin));
        if (hit) {
          t = Math.min(w.end, Math.max(hit.inicioMin + hit.duracaoMin, t + SLOT));
          continue;
        }
        let end = t;
        while (end < w.end && !busy.some((x) => overlap(end, end + SLOT, x.inicioMin, x.inicioMin + x.duracaoMin))) {
          end += SLOT;
        }
        if (end - t >= need) ranges.push([t, end]);
        t = end;
      }
    }
    return ranges;
  }
  function fmtDur(min) {
    if (min % 60 === 0) return min / 60 + " h";
    if (min === 30) return "30 min";
    return String(min / 60).replace(".", ",") + " h";
  }
  function formatFree(list, data, duracaoMin) {
    const need = duracaoMin || SLOT;
    const starts = [];
    for (const [a, b] of freeRanges(list, data, need)) {
      for (let t = a; t + need <= b; t += SLOT) starts.push(t);
    }
    if (!starts.length) return "Sem outra vaga nesse dia pra " + fmtDur(need) + ".";
    return "Horários livres pra " + fmtDur(need) + ": " + starts.map(minutesToHHMM).join(", ") + ".";
  }
  function suggest(list, data, duracaoMin, prefer) {
    const day = fromIso(data);
    const wins = windowsOn(day);
    const tryFrom = [];
    if (prefer != null) tryFrom.push(prefer);
    for (const w of wins) {
      for (let t = w.start; t + duracaoMin <= w.end; t += SLOT) {
        if (prefer != null && t === prefer) continue;
        tryFrom.push(t);
      }
    }
    for (const t of tryFrom) {
      if (!inWindows(t, t + duracaoMin)) continue;
      if (!conflicts(list, { data, inicioMin: t, duracaoMin }).length) return t;
    }
    return null;
  }

  const MONTHS = {
    janeiro: 0, fevereiro: 1, marco: 2, março: 2, abril: 3, maio: 4, junho: 5,
    julho: 6, agosto: 7, setembro: 8, outubro: 9, novembro: 10, dezembro: 11,
  };
  const WD = {
    domingo: 0, segunda: 1, "segunda-feira": 1, terca: 2, terça: 2, "terça-feira": 2, "terca-feira": 2,
    quarta: 3, "quarta-feira": 3, quinta: 4, "quinta-feira": 4, sexta: 5, "sexta-feira": 5,
    sabado: 6, sábado: 6,
  };

  function stripAccents(s) {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  }
  function nextWeekday(from, wd) {
    const d = startOfDay(from);
    const diff = (wd - d.getDay() + 7) % 7;
    return addDays(d, diff === 0 ? 0 : diff);
  }
  function mondayOf(d) {
    const x = startOfDay(d);
    const dow = x.getDay();
    return addDays(x, dow === 0 ? -6 : 1 - dow);
  }
  function dateOnWeek(monday, wd) {
    return wd === 0 ? addDays(monday, 6) : addDays(monday, wd - 1);
  }
  function wdName(name) {
    const k = name.toLowerCase().replace("ç", "c");
    return WD[name] ?? WD[k] ?? WD[stripAccents(k)];
  }
  function datesInRange(monday, a, b) {
    const out = [];
    let wd = a;
    for (let i = 0; i < 7; i++) {
      out.push(dateOnWeek(monday, wd));
      if (wd === b) break;
      wd = (wd + 1) % 7;
    }
    return out;
  }
  function resolveDayNumber(n, from) {
    const base = startOfDay(from);
    let d = new Date(base.getFullYear(), base.getMonth(), n);
    if (startOfDay(d) < base) d = new Date(base.getFullYear(), base.getMonth() + 1, n);
    return startOfDay(d);
  }
  function parseTimeToken(raw) {
    const t = raw.replace(",", ".").toLowerCase();
    const m = t.match(/^(\d{1,2})(?:[:h](\d{1,2}))?(?:\s*(h|hs|horas?))?$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = m[2] != null ? Number(m[2]) : 0;
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }
  function parseDurationHours(text) {
    const t = text.toLowerCase();
    let found = null;
    const re = /(\d+(?:[.,]\d+)?)\s*(?:h|hs|hora|horas)\b/g;
    let m;
    while ((m = re.exec(t))) found = Number(m[1].replace(",", "."));
    if (found != null) return clampDur(found * 60);
    const cada = t.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hs|hora|horas)\s*cada/);
    if (cada) return clampDur(Number(cada[1].replace(",", ".")) * 60);
    return null;
  }
  function extractTimes(text) {
    const times = [];
    const re = /(\d{1,2})(?:[:h](\d{2}))?(?:\s*h(?:oras?)?)?/gi;
    let m;
    const lower = text.toLowerCase();
    while ((m = re.exec(text))) {
      const after = lower.slice(m.index + m[0].length, m.index + m[0].length + 14);
      const before = lower.slice(Math.max(0, m.index - 24), m.index);
      const isClockCue = /\b(?:as|às|das)\s*$/.test(before) || /[:h]\d{2}/.test(m[0]);
      if (/\bdia\s+$/.test(before)) continue;
      if (/\b(?:segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)(?:-feira)?\s+$/.test(before) && !isClockCue) continue;
      if (!isClockCue && /^\s*(h|hs|hora|horas)\b/.test(after)) continue;
      const h = Number(m[1]);
      const min = m[2] != null ? Number(m[2]) : 0;
      if (h > 23 || min > 59) continue;
      if (h === 0 && !m[2] && !/0\s*h/.test(m[0])) continue;
      if (h < 7 && min === 0 && !m[2] && !isClockCue) continue;
      times.push({ min: h * 60 + min, index: m.index });
    }
    return times;
  }

  function parseIntent(raw) {
    const text = raw.replace(/\s+/g, " ").trim();
    const low = text.toLowerCase();
    const intent = classify(low);
    const base = { intent, raw: text, missing: [], slots: [] };

    if (intent === "help" || intent === "unknown") return base;
    if (intent === "show") return Object.assign(base, parseWhen(low));
    if (intent === "free") return Object.assign(base, parseWhen(low), { period: periodOf(low) });
    if (intent === "cancel") return Object.assign(base, parseWhen(low), { cliente: parseClient(text, low) });
    if (intent === "move") {
      const times = extractTimes(low);
      const from = times[0] ? times[0].min : null;
      const to = times[1] ? times[1].min : null;
      return Object.assign(base, parseWhen(low), { cliente: parseClient(text, low), from, to });
    }
    return Object.assign(base, parseBook(text, low));
  }

  function classify(low) {
    if (/^(ajuda|help|o que voce|o que você|comandos)\b/.test(low)) return "help";
    if (/\b(desmarca|desmarcar|cancela|cancelar|exclui|excluir|remove|remover)\b/.test(low)) return "cancel";
    if (/\b(troca|trocar|muda|mudar|passa|passar)\b/.test(low) && /\b(para|pra)\b/.test(low)) return "move";
    if (/\b(livre|livres|disponivel|disponível|vago|vaga)\b/.test(low)) return "free";
    if (/\b(mostra|mostrar|exibe|ver|agenda de|minha agenda)\b/.test(low) && !/\bagenda\s+\d/.test(low)) return "show";
    if (/\b(agenda|agendar|marca|marcar|coloca|colocar|poe|põe|bota)\b/.test(low)) return "book";
    if (parseClientFromLoose(low) && (extractTimes(low).length || parseDurationHours(low))) return "book";
    return "unknown";
  }

  function periodOf(low) {
    if (/\bmanh[aã]\b/.test(low)) return "manha";
    if (/\btarde\b/.test(low)) return "tarde";
    return "all";
  }

  function parseWhen(low) {
    const today = startOfDay(now());
    const nextWeek = /\bpr[oó]xima\s+semana\b/.test(low);
    const thisWeek = /\b(?:essa|esta)\s+semana\b/.test(low);
    const weekMonday = addDays(mondayOf(today), nextWeek ? 7 : 0);
    const pinWeek = thisWeek || nextWeek;

    if (/\bhoje\b/.test(low)) return { dates: [today], label: "hoje" };
    if (/\banteontem\b/.test(low)) return { dates: [addDays(today, -2)], label: "anteontem" };
    if (/\bontem\b/.test(low)) return { dates: [addDays(today, -1)], label: "ontem" };
    if (/\bdepois de amanh[aã]\b/.test(low)) return { dates: [addDays(today, 2)] };
    if (/\bamanh[aã]\b/.test(low)) return { dates: [addDays(today, 1)], label: "amanhã" };
    const monthHit = low.match(/\b(\d{1,2})\s+de\s+(janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/);
    if (monthHit) {
      const day = Number(monthHit[1]);
      const mo = MONTHS[stripAccents(monthHit[2]).replace("ç", "c")];
      let y = today.getFullYear();
      let d = new Date(y, mo, day);
      if (d < addDays(today, -60)) d = new Date(y + 1, mo, day);
      return { dates: [d] };
    }
    const iso = low.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
    if (iso) {
      const da = Number(iso[1]);
      const mo = Number(iso[2]) - 1;
      let y = iso[3] ? Number(iso[3]) : today.getFullYear();
      if (y < 100) y += 2000;
      let d = new Date(y, mo, da);
      if (!iso[3] && d < addDays(today, -60)) d = new Date(y + 1, mo, da);
      return { dates: [d] };
    }

    const listed = parseListedDays(low, today);
    if (listed) return listed;

    const numbered = parseDateSpan(low, today);
    if (numbered) return numbered;

    const span = low.match(/\b(?:de\s+)?(segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)(?:-feira)?\s+a(?:té)?\s+(segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)/);
    if (span) {
      const a = wdName(span[1]);
      const b = wdName(span[2]);
      if (a != null && b != null) {
        let startDate = pinWeek ? dateOnWeek(weekMonday, a) : nextWeekday(today, a);
        if (startDate < today) startDate = nextWeekday(today, a);
        const monday = mondayOf(startDate);
        const dates = datesInRange(monday, a, b).filter((d) => d >= today);
        return { dates, weekdays: dates.map(weekday) };
      }
    }

    const days = [];
    const seen = new Set();
    for (const [name, wd] of Object.entries(WD)) {
      const re = new RegExp(`\\b${name.replace("-", "[- ]?")}\\b`);
      if (re.test(low) && !seen.has(wd)) {
        seen.add(wd);
        days.push(pinWeek ? dateOnWeek(weekMonday, wd) : nextWeekday(today, wd));
      }
    }
    if (days.length) {
      days.sort((a, b) => a - b);
      return { dates: days, weekdays: [...seen] };
    }
    if (pinWeek) {
      const dates = [1, 2, 3, 4, 5, 6].map((wd) => dateOnWeek(weekMonday, wd));
      return { dates, weekdays: [1, 2, 3, 4, 5, 6] };
    }
    return { dates: [] };
  }

  const WD_ALT = "segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo";

  function resolveCalendarDay(dayNum, wd, from) {
    const base = startOfDay(from);
    for (let monthOffset = 0; monthOffset < 14; monthOffset++) {
      const d = startOfDay(new Date(base.getFullYear(), base.getMonth() + monthOffset, dayNum));
      if (d.getDate() !== dayNum) continue;
      if (d < base) continue;
      if (wd == null || d.getDay() === wd) return d;
    }
    return resolveDayNumber(dayNum, base);
  }

  function parseListedDays(low, today) {
    const re = new RegExp(
      `\\b(${WD_ALT})(?:-feira)?\\s*,?\\s*(?:dia\\s+)?(\\d{1,2})\\b(?![:h])`,
      "gi"
    );
    const hits = [];
    let m;
    while ((m = re.exec(low))) {
      const dayNum = Number(m[2]);
      if (dayNum < 1 || dayNum > 31) continue;
      const wd = wdName(m[1]);
      if (wd == null) continue;
      hits.push({ wd, dayNum, index: m.index, end: m.index + m[0].length });
    }
    if (!hits.length) return null;
    if (hits.length === 2) {
      const between = low.slice(hits[0].end, hits[1].index);
      if (/^\s*a(?:té)?\s*$/i.test(between)) return null;
    }
    const seen = new Set();
    const dates = [];
    for (const h of hits) {
      const d = resolveCalendarDay(h.dayNum, h.wd, today);
      const key = isoDate(d);
      if (seen.has(key)) continue;
      seen.add(key);
      dates.push(d);
    }
    dates.sort((a, b) => a - b);
    return { dates, weekdays: dates.map(weekday) };
  }

  function parseDateSpan(low, today) {
    const re = new RegExp(
      `(?:\\bde\\s+)?(?:(${WD_ALT})(?:-feira)?\\s*,?\\s*)?(?:dia\\s+)?(\\d{1,2})\\s+a(?:té)?\\s+(?:(${WD_ALT})(?:-feira)?\\s*,?\\s*)?(?:dia\\s+)?(\\d{1,2})\\b`,
      "i"
    );
    const m = low.match(re);
    if (!m) return null;
    const hasWd = !!(m[1] || m[3]);
    const hasDia = /\bdia\s+\d{1,2}\b/.test(m[0]);
    if (!hasWd && !hasDia) return null;
    const dayA = Number(m[2]);
    const dayB = Number(m[4]);
    if (dayA < 1 || dayA > 31 || dayB < 1 || dayB > 31) return null;
    const wdA = m[1] ? wdName(m[1]) : null;
    const wdB = m[3] ? wdName(m[3]) : null;
    const start = resolveCalendarDay(dayA, wdA, today);
    let end = resolveCalendarDay(dayB, wdB, start);
    if (end < start) end = resolveCalendarDay(dayB, wdB, addDays(start, 1));
    const dates = [];
    for (let d = start; d <= end; d = addDays(d, 1)) dates.push(startOfDay(d));
    return { dates, weekdays: dates.map(weekday) };
  }

  const NAME_STOP = "segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo|hoje|ontem|anteontem|amanhã|amanha|essa|esta|proxima|próxima|semana|das|às|as|de\\s+segunda|na |no |em |1 hora|uma hora";
  const NAME = `([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ']*(?:\\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ']*){0,3}?)(?=\\s+(?:${NAME_STOP})|$)`;

  function parseClient(text, low) {
    const loja = text.match(new RegExp("loja\\s+d[oea]\\s+" + NAME, "i"));
    if (loja) return sanitizeClient("Loja do " + loja[1]);
    const lead = text.match(new RegExp("\\b(?:cliente|pra|para(?:\\s+a|\\s+o)?)\\s+" + NAME, "i"));
    if (lead) {
      const clean = sanitizeClient(lead[1]);
      if (clean) return clean;
    }
    const of = text.match(new RegExp("\\b(?:d[aoe])\\s+" + NAME, "i"));
    if (of) {
      const clean = sanitizeClient(of[1]);
      if (clean) return clean;
    }
    const verb = text.match(new RegExp("\\b(?:coloca(?:r)?|marca(?:r)?|agenda(?:r)?|p[oõ]e|bota)\\s+(?:o\\s+|a\\s+)?" + NAME, "i"));
    if (verb) {
      const clean = sanitizeClient(verb[1]);
      if (clean) return clean;
    }
    return parseClientFromLoose(low);
  }

  function parseClientFromLoose(low) {
    const stop = new Set(["agenda","agendar","marca","marcar","coloca","colocar","desmarca","desmarcar","cancela","cancelar","exclui","excluir","remove","remover","troca","trocar","muda","mudar","poe","põe","bota","pra","para","as","às","das","de","do","da","na","no","em","uma","um","hora","horas","horario","horário","hoje","ontem","anteontem","amanha","amanhã","segunda","terca","terça","quarta","quinta","sexta","sabado","sábado","feira","total","cada","dia","dias","cliente","carro","som","seiko","h","hs","e","o","a","os","i"]);
    const words = low.split(/[^a-zà-ÿ0-9']+/i).filter(Boolean);
    const names = [];
    for (const w of words) {
      if (stop.has(w) || /^\d/.test(w)) continue;
      names.push(w);
    }
    if (!names.length) return null;
    return sanitizeClient(names.slice(0, 3).join(" "));
  }

  function sanitizeClient(s) {
    if (!s) return null;
    let t = s.replace(/\b(segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|feira|hoje|ontem|anteontem|amanhã|amanha|cliente|hora|horas)\b/gi, "").trim();
    t = t.replace(/\s+/g, " ").replace(/^d[oea]\s+/i, "").replace(/\s+d[oea]$/i, "").trim();
    if (t.length < 2) return null;
    return t.replace(/[A-Za-zÀ-ÿ]+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  }

  function extractRanges(low) {
    const ranges = [];
    const re = /\b(?:das?\s+)?(\d{1,2}(?::\d{2})?)\s*(?:h|hs)?\s*(?:as|às|ate|até|-|–)\s*(\d{1,2}(?::\d{2})?)/gi;
    let m;
    while ((m = re.exec(low))) {
      const a = parseTimeToken(m[1]);
      const b = parseTimeToken(m[2]);
      if (a == null || b == null || b <= a) continue;
      ranges.push({ inicioMin: a, duracaoMin: clampDur(b - a) });
    }
    return ranges;
  }

  function parseBook(text, low) {
    const when = parseWhen(low);
    const cliente = parseClient(text, low);
    const times = extractTimes(low);
    const ranges = extractRanges(low);
    let inicioMin = null;
    let fimMin = null;
    if (ranges.length) {
      inicioMin = ranges[0].inicioMin;
      fimMin = ranges[0].inicioMin + ranges[0].duracaoMin;
    } else if (times.length >= 2 && /às|as|das/.test(low)) {
      inicioMin = times[0].min;
      fimMin = times[1].min;
    } else if (times.length === 1) {
      inicioMin = times[0].min;
    }

    let duracaoMin = parseDurationHours(low);
    const cada = low.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hs|hora|horas)\s*cada/);
    if (cada) duracaoMin = clampDur(Number(cada[1].replace(",", ".")) * 60);

    let totalH = null;
    const tot = low.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hs|horas?)\s*(?:no total|total)/) || low.match(/agenda\s+(\d+(?:[.,]\d+)?)\s*(?:h|hs|horas?)/);
    if (tot) totalH = Number(tot[1].replace(",", "."));

    const nDays = when.dates.length || 1;
    let durationAssumed = false;
    if (inicioMin != null && fimMin != null && fimMin > inicioMin) {
      duracaoMin = clampDur(fimMin - inicioMin);
    }
    if (!duracaoMin && totalH && nDays) duracaoMin = clampDur((totalH / nDays) * 60);
    if (!duracaoMin && totalH && nDays === 1) duracaoMin = clampDur(totalH * 60);
    if (!duracaoMin && inicioMin != null && fimMin == null) {
      duracaoMin = 60;
      durationAssumed = true;
    }

    if (totalH && duracaoMin && when.dates.length) {
      const per = totalH / when.dates.length;
      if (Math.abs(per * 60 - duracaoMin) > 20 && /2 horas na|1 hora|i hora/.test(low)) {
        /* keep explicit per-day if present */
      }
    }

    const perDay = parsePerDayHours(low, when.dates);
    const blocks = ranges.length
      ? ranges
      : [{ inicioMin, duracaoMin: duracaoMin }];
    const slots = [];
    for (const [i, d] of (when.dates || []).entries()) {
      for (const b of blocks) {
        slots.push({
          data: isoDate(d),
          date: d,
          inicioMin: b.inicioMin,
          duracaoMin: perDay[i] || b.duracaoMin,
        });
      }
    }

    const missing = [];
    if (!cliente) missing.push("cliente");
    if (!when.dates.length) missing.push("dia");
    if (slots.some((s) => s.inicioMin == null)) missing.push("horário");
    if (slots.some((s) => !s.duracaoMin)) missing.push("duração");

    return {
      cliente,
      servico: "Carro de som",
      dates: when.dates,
      weekdays: when.weekdays,
      inicioMin,
      duracaoMin,
      slots,
      missing,
      durationAssumed,
    };
  }

  function parsePerDayHours(low, dates) {
    if (!dates || !dates.length) return [];
    const map = {};
    const re = /(\d+(?:[.,]\d+)?)\s*(?:h|hs|horas?)\s*(?:na|n[oa]|de\s+)?\s*(segunda|terça|terca|quarta|quinta|sexta|sábado|sabado)/g;
    let m;
    while ((m = re.exec(low))) {
      const wd = WD[m[2].replace("terca", "terça").replace("sabado", "sábado")];
      if (wd != null) map[wd] = clampDur(Number(m[1].replace(",", ".")) * 60);
    }
    const iHora = /i hora/.test(low);
    return dates.map((d) => {
      const wd = weekday(d);
      if (map[wd]) return map[wd];
      if (iHora && wd === 5) return 60;
      return null;
    });
  }

  function askMissing(parsed) {
    const q = {
      cliente: "Qual o nome do cliente?",
      dia: "Qual o dia? (ex.: segunda, amanhã, 12/10)",
      horário: "Que horas começa?",
      duração: "Quantas horas em cada dia?",
    };
    return parsed.missing.map((k) => q[k] || k).join(" ");
  }

  async function runCommand(text, extra = {}) {
    const merged = extra.raw || text;
    const parsed = parseIntent(merged);
    if (extra.patch) Object.assign(parsed, extra.patch);
    if (extra.cliente) parsed.cliente = extra.cliente;
    if (extra.inicioMin != null) {
      parsed.inicioMin = extra.inicioMin;
      (parsed.slots || []).forEach((s) => (s.inicioMin = extra.inicioMin));
    }
    if (extra.duracaoMin != null) {
      parsed.duracaoMin = extra.duracaoMin;
      (parsed.slots || []).forEach((s) => {
        if (!s.duracaoMin) s.duracaoMin = extra.duracaoMin;
      });
    }
    if (extra.dates) {
      parsed.dates = extra.dates;
      parsed.slots = extra.dates.map((d) => ({
        data: isoDate(d),
        date: d,
        inicioMin: parsed.inicioMin,
        duracaoMin: parsed.duracaoMin,
      }));
      parsed.missing = parsed.missing.filter((x) => x !== "dia");
    }

    switch (parsed.intent) {
      case "help":
        return say("ok", "Pode falar assim: “Agendar cliente Ana segunda, quarta e sexta às 9h, 1 hora”. Também: mostra agenda, horários livres, desmarca, troca horário.");
      case "unknown":
        return say("bad", "Não entendi. Tenta: agenda, mostra, livres, desmarca ou troca.");
      case "show":
        return doShow(parsed);
      case "free":
        return doFree(parsed);
      case "cancel":
        return doCancel(parsed);
      case "move":
        return doMove(parsed);
      case "book":
        return doBook(parsed);
      default:
        return say("bad", "Não entendi.");
    }
  }

  function say(kind, html) {
    const div = document.createElement("div");
    div.className = "msg " + kind;
    div.innerHTML = html;
    logEl.appendChild(div);
    logEl.scrollTop = logEl.scrollHeight;
    return div;
  }
  function sayMe(text) {
    const div = document.createElement("div");
    div.className = "msg me";
    div.textContent = text;
    logEl.appendChild(div);
    logEl.scrollTop = logEl.scrollHeight;
  }

  async function doShow(parsed) {
    const list = await store.all();
    const dates = parsed.dates.length ? parsed.dates : [startOfDay(now())];
    cursor = dates[0];
    if (dates.length === 1) view = "dia";
    else view = "semana";
    render();
    const chunks = dates.map((d) => describeDay(list, d));
    say("ok", chunks.join("<br><br>"));
  }

  function describeDay(list, d) {
    const iso = isoDate(d);
    if (!isOpenDay(d)) return `<strong>${fmtLong(d)}</strong> — fechado (só seg–sáb).`;
    const items = onDate(list, iso);
    if (!items.length) return `<strong>${fmtLong(d)}</strong> — tudo livre nas janelas.`;
    const rows = items.map((x) => `${minutesToHHMM(x.inicioMin)}–${minutesToHHMM(x.inicioMin + x.duracaoMin)} · ${esc(x.cliente)}`).join("<br>");
    return `<strong>${fmtLong(d)}</strong><br>${rows}`;
  }

  async function doFree(parsed) {
    const list = await store.all();
    const dates = parsed.dates.length ? parsed.dates : [startOfDay(now())];
    cursor = dates[0];
    render();
    const html = dates.map((d) => {
      if (!isOpenDay(d)) return `<strong>${fmtLong(d)}</strong> — fechado.`;
      const wins = windowsOn(d).filter((w) => {
        if (parsed.period === "manha") return w.start < hm("12:00");
        if (parsed.period === "tarde") return w.start >= hm("12:00");
        return true;
      });
      const bits = [];
      for (const w of wins) {
        const busy = onDate(list, isoDate(d));
        let t = w.start;
        while (t < w.end) {
          const hit = busy.find((x) => overlap(t, t + SLOT, x.inicioMin, x.inicioMin + x.duracaoMin));
          if (hit) {
            t = hit.inicioMin + hit.duracaoMin;
            continue;
          }
          let end = t;
          while (end < w.end && !busy.some((x) => overlap(end, end + SLOT, x.inicioMin, x.inicioMin + x.duracaoMin))) {
            end += SLOT;
          }
          bits.push(`${minutesToHHMM(t)}–${minutesToHHMM(end)}`);
          t = end;
        }
      }
      return `<strong>${fmtLong(d)}</strong> — ${bits.length ? bits.join(", ") : "sem vaga nessa faixa"}`;
    }).join("<br>");
    say("ok", html);
  }

  async function doCancel(parsed) {
    const list = await store.all();
    const hits = findHits(list, parsed);
    if (!hits.length) return say("bad", "Não achei esse horário. Diz o cliente e o dia.");
    if (hits.length > 1 && parsed.dates.length !== 1) {
      return confirmList(hits, "Qual desmarcar?", async (item) => {
        item.status = "cancelado";
        await store.put(item);
        render();
        say("ok", `Cancelei ${esc(item.cliente)} em ${fmtLong(fromIso(item.data))} às ${minutesToHHMM(item.inicioMin)}.`);
      });
    }
    for (const item of hits) {
      item.status = "cancelado";
      await store.put(item);
    }
    render();
    say("ok", hits.length > 1
      ? `Cancelei ${hits.length} horários de ${esc(hits[0].cliente)}.`
      : `Cancelei ${esc(hits[0].cliente)} em ${fmtLong(fromIso(hits[0].data))} às ${minutesToHHMM(hits[0].inicioMin)}.`);
  }

  async function doMove(parsed) {
    const list = await store.all();
    if (parsed.to == null) return say("bad", "Pra que horas quer passar?");
    const hits = findHits(list, parsed).filter((x) => parsed.from == null || x.inicioMin === parsed.from);
    if (!hits.length) return say("bad", "Não achei o horário pra trocar.");
    const item = hits[0];
    const dur = item.duracaoMin;
    if (!inWindows(parsed.to, parsed.to + dur)) {
      return say("bad", `Esse horário sai da janela (8:30–11:30 e 14:00–18:00).`);
    }
    const clash = conflicts(list, { data: item.data, inicioMin: parsed.to, duracaoMin: dur, ignoreId: item.id });
    if (clash.length) {
      const s = suggest(list, item.data, dur, parsed.to);
      return say("bad", `Conflito com ${esc(clash[0].cliente)} (${minutesToHHMM(clash[0].inicioMin)}). ${s != null ? "Livre às " + minutesToHHMM(s) + "." : "Sem vaga nesse dia."}`);
    }
    item.inicioMin = parsed.to;
    item.updatedAt = new Date().toISOString();
    await store.put(item);
    render();
    say("ok", `Passei ${esc(item.cliente)} para ${minutesToHHMM(item.inicioMin)} em ${fmtLong(fromIso(item.data))}.`);
  }

  function findHits(list, parsed) {
    let items = active(list);
    if (parsed.cliente) {
      const n = stripAccents(parsed.cliente.toLowerCase());
      items = items.filter((x) => {
        const c = stripAccents(x.cliente.toLowerCase());
        return c.includes(n) || n.includes(c) || n.split(/\s+/).some((w) => w.length > 2 && c.includes(w));
      });
    }
    if (parsed.dates && parsed.dates.length) {
      const set = new Set(parsed.dates.map(isoDate));
      items = items.filter((x) => set.has(x.data));
    }
    if (parsed.inicioMin != null) items = items.filter((x) => x.inicioMin === parsed.inicioMin);
    return items.sort((a, b) => a.data.localeCompare(b.data) || a.inicioMin - b.inicioMin);
  }

  function confirmList(items, title, onPick) {
    const el = say("ok", `${esc(title)}<menu></menu>`);
    const menu = el.querySelector("menu");
    for (const item of items.slice(0, 8)) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = `${item.cliente} · ${fmtLong(fromIso(item.data))} ${minutesToHHMM(item.inicioMin)}`;
      b.onclick = () => onPick(item);
      menu.appendChild(b);
    }
  }

  async function doBook(parsed, opts = {}) {
    if (parsed.missing.includes("cliente")) {
      pending = { kind: "need", field: "cliente", parsed };
      return say("ok", askMissing(parsed));
    }
    if (parsed.missing.includes("dia")) {
      pending = { kind: "need", field: "dia", parsed };
      return say("ok", askMissing(parsed));
    }
    if (parsed.missing.includes("horário")) {
      pending = { kind: "need", field: "horário", parsed };
      return say("ok", askMissing(parsed));
    }
    if (parsed.missing.includes("duração")) {
      pending = { kind: "need", field: "duração", parsed };
      return say("ok", askMissing(parsed));
    }

    const list = await store.all();
    const serieId = parsed.slots.length > 1 ? uid() : null;
    const { blocked, already, ok } = splitSlots(list, parsed);

    if (!ok.length && !already.length) {
      return say("bad", "Não marquei nada.<br>" + blocked.map((b) => b.reason).join("<br>"));
    }
    if (ok.length) await saveSlots(ok, parsed, serieId, opts);
    if (parsed.slots[0]) {
      cursor = parsed.slots[0].date;
      view = parsed.slots.length > 1 ? "semana" : view;
      render();
    }
    const parts = [];
    if (ok.length) parts.push(resumeSave(ok, parsed));
    if (already.length) {
      const lines = already.map((s) => `${fmtLong(fromIso(s.data))} · ${minutesToHHMM(s.inicioMin)}–${minutesToHHMM(s.inicioMin + s.duracaoMin)}`);
      parts.push(`Já estava com <strong>${esc(parsed.cliente)}</strong> nesse horário:<br>${lines.join("<br>")}`);
    }
    if (blocked.length) parts.push("Não sobrescrevi:<br>" + blocked.map((b) => b.reason).join("<br>"));
    say(blocked.length ? "bad" : "ok", parts.join("<br><br>"));
  }

  function splitSlots(list, parsed) {
    const blocked = [];
    const already = [];
    const ok = [];
    for (const s of parsed.slots) {
      const day = fromIso(s.data);
      const faixa = `${minutesToHHMM(s.inicioMin)}–${minutesToHHMM(s.inicioMin + s.duracaoMin)}`;
      if (!isOpenDay(day)) {
        blocked.push({ s, reason: `${fmtLong(day)} é domingo — carro não roda.` });
        continue;
      }
      if (s.inicioMin == null || !s.duracaoMin) continue;
      if (!inWindows(s.inicioMin, s.inicioMin + s.duracaoMin)) {
        blocked.push({
          s,
          reason: `${fmtLong(day)} ${faixa} sai da janela (8:30–11:30 / 14:00–18:00). ${formatFree(list, s.data, s.duracaoMin)}`,
        });
        continue;
      }
      const clash = conflicts(list, s);
      if (clash.length) {
        const identical = clash.every((c) => sameClient(c.cliente, parsed.cliente) && c.inicioMin === s.inicioMin && c.duracaoMin === s.duracaoMin);
        if (identical) {
          already.push(s);
          continue;
        }
        const c = clash[0];
        blocked.push({
          s,
          reason: `${fmtLong(day)} ${faixa} já está com ${esc(c.cliente)} (${minutesToHHMM(c.inicioMin)}–${minutesToHHMM(c.inicioMin + c.duracaoMin)}). ${formatFree(list, s.data, s.duracaoMin)}`,
          owner: c.cliente,
        });
        continue;
      }
      ok.push(s);
    }
    return { blocked, already, ok };
  }

  async function saveSlots(slots, parsed, serieId, opts = {}) {
    const nowIso = new Date().toISOString();
    const matched = parsed.clientObj || findClientByName(parsed.cliente);
    const clienteNome = matched ? matched.nome : parsed.cliente;
    const descHora = parsed.descontoHora != null
      ? parsed.descontoHora
      : (matched ? clientEffectiveDiscount(matched) : 0);
    for (const s of slots) {
      await store.put({
        id: uid(),
        serieId,
        cliente: clienteNome,
        servico: parsed.servico || "Carro de som",
        data: s.data,
        inicioMin: s.inicioMin,
        duracaoMin: s.duracaoMin,
        observacoes: parsed.observacoes || "",
        desconto: 0,
        descontoHora: descHora,
        pago: false,
        status: "ativo",
        createdAt: nowIso,
        updatedAt: nowIso,
      }, opts);
    }
    cursor = slots[0].date;
    render();
  }

  function resumeSave(slots, parsed) {
    const lines = slots.map((s) => `${fmtLong(fromIso(s.data))} · ${minutesToHHMM(s.inicioMin)}–${minutesToHHMM(s.inicioMin + s.duracaoMin)}`);
    const note = parsed.durationAssumed ? "<br>Contei 1 hora — a frase não disse o fim." : "";
    return `Marcado: <strong>${esc(parsed.cliente)}</strong><br>${lines.join("<br>")}${note}`;
  }

  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  async function continuePending(text) {
    if (!pending) return false;
    const p = pending;
    pending = null;
    if (p.kind !== "need") return false;
    if (p.field === "cliente") {
      p.parsed.cliente = sanitizeClient(text) || text.trim();
      p.parsed.missing = p.parsed.missing.filter((x) => x !== "cliente");
      return runCommand(p.parsed.raw, { patch: p.parsed });
    }
    if (p.field === "dia") {
      const w = parseWhen(text.toLowerCase());
      if (!w.dates.length) {
        pending = p;
        return say("ok", "Não peguei o dia. Ex.: sexta, amanhã, 12/10.");
      }
      return runCommand(p.parsed.raw, { patch: p.parsed, dates: w.dates });
    }
    if (p.field === "horário") {
      const t = extractTimes(text.toLowerCase())[0] || (parseTimeToken(text.trim()) != null ? { min: parseTimeToken(text.trim()) } : null);
      if (!t) {
        pending = p;
        return say("ok", "Que horas? Ex.: 9h ou 15:00.");
      }
      return runCommand(p.parsed.raw, { patch: p.parsed, inicioMin: t.min });
    }
    if (p.field === "duração") {
      const d = parseDurationHours(text) || (() => {
        const n = Number(text.replace(",", ".").replace(/[^\d.]/g, ""));
        return Number.isFinite(n) && n > 0 ? clampDur(n * 60) : null;
      })();
      if (!d) {
        pending = p;
        return say("ok", "Quantas horas? Ex.: 1 hora.");
      }
      return runCommand(p.parsed.raw, { patch: p.parsed, duracaoMin: d });
    }
    return false;
  }

  async function render() {
    const list = await store.all();
    if (view === "dia") renderDay(list);
    else if (view === "semana") renderWeek(list);
    else renderMonth(list);
    document.querySelectorAll(".views button").forEach((b) => {
      if (b.dataset.view) b.classList.toggle("is-on", b.dataset.view === view);
    });
    renderDash(list);
    updateSidebarAndLegend(list);
    renderClients();
    paintAgendaSearch(list);
  }

  function agendaSearchQuery() {
    const el = $("agendaSearch");
    return el ? el.value.trim() : "";
  }
  function paintAgendaSearch(list) {
    const box = $("searchResults");
    const ws = document.querySelector(".agenda-workspace");
    if (!box) return;
    const q = agendaSearchQuery();
    if (!q) {
      box.hidden = true;
      box.innerHTML = "";
      if (ws) ws.hidden = false;
      return;
    }
    const norm = clientKey(q);
    const hits = active(list)
      .filter((x) => clientKey(x.cliente).includes(norm))
      .sort((a, b) => a.data.localeCompare(b.data) || a.inicioMin - b.inicioMin);
    if (ws) ws.hidden = true;
    box.hidden = false;
    if (!hits.length) {
      box.innerHTML = `<p class="search-empty">Nenhum horário de "${esc(q)}" na agenda.</p>`;
      return;
    }
    const total = hits.reduce((s, x) => s + figures(x).total, 0);
    box.innerHTML =
      `<p class="search-total">${hits.length} ${hits.length === 1 ? "horário" : "horários"} · Total ${money(total)}</p>` +
      hits.map((x) => {
        const d = fromIso(x.data);
        const ddmm = `${x.data.slice(8, 10)}/${x.data.slice(5, 7)}`;
        return `<button type="button" class="search-hit" data-goto="${x.data}">` +
          `<span class="sh-date">${esc(WEEKDAYS_SHORT[d.getDay()])} ${esc(ddmm)}</span>` +
          `<span class="sh-time">${esc(minutesToHHMM(x.inicioMin))}–${esc(minutesToHHMM(x.inicioMin + x.duracaoMin))} · ${esc(x.cliente)}</span>` +
          `<span class="sh-value">${esc(money(figures(x).total))}</span></button>`;
      }).join("");
  }
  const agendaSearchEl = $("agendaSearch");
  if (agendaSearchEl) agendaSearchEl.addEventListener("input", async () => {
    paintAgendaSearch(await store.all());
  });
  const searchResultsEl = $("searchResults");
  if (searchResultsEl) searchResultsEl.addEventListener("click", (e) => {
    const hit = e.target.closest("[data-goto]");
    if (!hit) return;
    const input = $("agendaSearch");
    if (input) input.value = "";
    cursor = fromIso(hit.dataset.goto);
    view = "dia";
    render();
  });

  function dashBounds() {
    const today = startOfDay(now());
    if (dashRange === "hoje") return { from: isoDate(today), to: isoDate(today), label: "Hoje" };
    if (dashRange === "semana") {
      const mon = mondayOf(today);
      const sat = addDays(mon, 5);
      return { from: isoDate(mon), to: isoDate(sat), label: "Esta semana" };
    }
    if (dashRange === "mes") {
      const month = dashMonth || today;
      const from = new Date(month.getFullYear(), month.getMonth(), 1);
      const to = new Date(month.getFullYear(), month.getMonth() + 1, 0);
      const label = from.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
      return { from: isoDate(from), to: isoDate(to), label: label.charAt(0).toUpperCase() + label.slice(1) };
    }
    const fromEl = $("dashFrom");
    const toEl = $("dashTo");
    let from = fromEl && fromEl.value ? fromEl.value : isoDate(today);
    let to = toEl && toEl.value ? toEl.value : isoDate(today);
    if (from > to) [from, to] = [to, from];
    return { from, to, label: "Período" };
  }
  function inPeriod(iso, from, to) {
    return iso >= from && iso <= to;
  }
  function fmtIso(iso) {
    const d = fromIso(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  }
  function payBadge(estado, title) {
    if (estado === "pago") return `<span class="pay is-on" aria-label="Pago">Pago</span>`;
    if (estado === "parcial") {
      return `<span class="pay is-part" aria-label="Parcial"${title ? ` title="${esc(title)}"` : ""}>Parcial</span>`;
    }
    return `<span class="pay is-off" aria-label="Pendente">Pendente</span>`;
  }
  function discountsFor(cliente, from, to) {
    const key = clientKey(cliente);
    return discounts
      .filter((p) => clientKey(p.cliente) === key && inPeriod(p.data, from, to))
      .sort((a, b) => a.data.localeCompare(b.data) || String(a.createdAt).localeCompare(String(b.createdAt)));
  }
  function paymentsFor(cliente, from, to) {
    const key = clientKey(cliente);
    return payments
      .filter((p) => clientKey(p.cliente) === key && inPeriod(p.data, from, to))
      .sort((a, b) => a.data.localeCompare(b.data) || String(a.createdAt).localeCompare(String(b.createdAt)));
  }
  function clientKey(name) {
    return stripAccents(String(name || "").toLowerCase()).trim();
  }

  function fmtDiegoDayShort(iso) {
    const dt = fromIso(iso);
    const dows = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
    return `${dows[dt.getDay()]} ${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`;
  }

  function renderDiegoCard(list) {
    const card = $("diegoCard");
    if (!card) return;
    const state = computeDiegoState(list, diegoSettlements);
    const hasDue = state.totalMin > 0 && state.agendamentoIds.length > 0;
    const totalLine = hasDue
      ? `${fmtHoursNum(state.totalHours)} — ${money(state.totalReais)} a pagar`
      : `Nada a pagar ao Diego — ${money(0)}`;

    const weeksHtml = hasDue
      ? `<div class="diego-weeks">
          ${state.weeks
            .map(
              (wk) => `<div class="diego-week-row">
                <span>${esc(wk.label)}</span>
                <span class="diego-week-val">${esc(fmtHoursNum(wk.horas))} — ${esc(money(wk.reais))}</span>
              </div>`
            )
            .join("")}
          ${state.weeks.length > 1
            ? `<div class="diego-week-row is-sum">
                <span>Total pendente</span>
                <span>${esc(fmtHoursNum(state.totalHours))} — ${esc(money(state.totalReais))}</span>
              </div>`
            : ""}
        </div>`
      : "";

    const daysHtml = hasDue
      ? `<details class="diego-days-details" open>
          <summary>
            <span>Dias na conta (${state.pendingItems.length})</span>
            <span>${esc(fmtHoursNum(state.totalHours))}</span>
          </summary>
          <ul class="diego-days-list">
            ${state.pendingItems
              .map((item) => {
                const faixa = `${minutesToHHMM(item.inicioMin)}–${minutesToHHMM(item.inicioMin + item.duracaoMin)}`;
                return `<li>
                  <span><strong>${esc(item.cliente)}</strong> — ${esc(fmtDiegoDayShort(item.data))}, ${esc(faixa)}</span>
                  <span class="diego-day-hours">${esc(fmtHours(item.duracaoMin))}</span>
                </li>`;
              })
              .join("")}
          </ul>
        </details>`
      : "";

    const histRows = diegoSettlements.slice(0, 8);
    const histHtml = histRows.length
      ? `<ul class="diego-hist-list">
          ${histRows
            .map(
              (h) => `<li>
                <span>${esc(fmtIso(h.pagoEm))} — ${esc(fmtHoursNum(h.horas))}</span>
                <strong>${esc(money(h.valor_total))}</strong>
              </li>`
            )
            .join("")}
        </ul>`
      : `<p class="diego-hist-empty">Nenhum acerto registrado ainda.</p>`;

    card.innerHTML = `
      <div class="diego-head">
        <h3 id="diegoTitle" class="diego-title">🚗 Diego — Acerto do motorista</h3>
        <span class="diego-rate-badge">${esc(money(DIEGO_RATE))}/h</span>
      </div>
      <div class="diego-total ${hasDue ? "is-due" : "is-clear"}">
        <div class="diego-total-main">${esc(totalLine)}</div>
        <p class="diego-scope-note">Contando horas rodadas de ${esc(fmtIso(state.startDate))} até ${esc(fmtDiegoDayShort(state.endDate))} (semanas futuras entram quando chegar a semana delas).</p>
      </div>
      ${weeksHtml}
      ${daysHtml}
      <p id="diegoErr" class="err" hidden></p>
      <button type="button" id="diegoPayBtn" class="diego-pay-btn"${!hasDue || diegoPaying ? " disabled" : ""}>
        ${hasDue
          ? (diegoPaying ? "Salvando acerto..." : `Acertei com o Diego — ${esc(money(state.totalReais))}`)
          : "Nada pendente"}
      </button>
      <div class="diego-hist">
        <h4 class="diego-hist-title">Últimos acertos</h4>
        ${histHtml}
      </div>
    `;

    const payBtn = $("diegoPayBtn");
    if (payBtn) {
      payBtn.addEventListener("click", handleDiegoPay);
    }
  }

  async function handleDiegoPay() {
    if (diegoPaying) return;
    const errEl = $("diegoErr");
    if (errEl) errEl.hidden = true;
    diegoPaying = true;
    const payBtn = $("diegoPayBtn");
    if (payBtn) {
      payBtn.disabled = true;
      payBtn.textContent = "Conferindo...";
    }
    try {
      await diegoStore.pull();
      const freshList = await store.all();
      const state = computeDiegoState(freshList, diegoSettlements);
      if (!state.agendamentoIds.length || state.totalMin <= 0) {
        diegoPaying = false;
        renderDiegoCard(freshList);
        say("ok", "Nada pendente para acertar com o Diego.");
        return;
      }
      const confirmed = await confirmAction({
        title: "Confirmar acerto do Diego?",
        msg: `Tem certeza? Vai marcar ${fmtHoursNum(state.totalHours)} — ${money(state.totalReais)} como pago ao Diego.`,
        okLabel: "Sim, marquei como pago",
      });
      if (!confirmed) {
        diegoPaying = false;
        renderDiegoCard(freshList);
        return;
      }
      if (payBtn) payBtn.textContent = "Salvando acerto...";
      await diegoStore.create({
        horas: state.totalHours,
        valor_hora: DIEGO_RATE,
        valor_total: state.totalReais,
        agendamentoIds: state.agendamentoIds,
        pagoEm: isoDate(startOfDay(now())),
      });
      diegoPaying = false;
      renderDash(freshList);
      say("ok", `Acerto do Diego registrado: ${fmtHoursNum(state.totalHours)} — ${money(state.totalReais)}.`);
    } catch (err) {
      diegoPaying = false;
      const freshList = await store.all().catch(() => []);
      renderDiegoCard(freshList);
      const errNow = $("diegoErr");
      if (errNow) {
        errNow.hidden = false;
        errNow.textContent = (err && err.message) || "Não salvou o acerto, tente de novo.";
      }
    }
  }

  function renderDash(list) {
    renderDiegoCard(list);
    const { from, to, label } = dashBounds();
    const monthNav = $("dashMonthNav");
    if (monthNav) monthNav.hidden = dashRange !== "mes";
    const monthLabel = $("dashMonthLabel");
    if (monthLabel && dashRange === "mes") monthLabel.textContent = label;
    const span = $("dashSpan");
    if (span) span.textContent = `${label} · ${fmtIso(from)} – ${fmtIso(to)} · ${money(settings.valorHora)}/h`;
    const hint = $("rateHint");
    if (hint) hint.textContent = money(settings.valorHora) + "/h";

    const jobs = active(list)
      .filter((x) => inPeriod(x.data, from, to))
      .sort((a, b) => a.data.localeCompare(b.data) || a.inicioMin - b.inicioMin);

    const byClient = new Map();
    for (const x of jobs) {
      const k = clientKey(x.cliente);
      if (!byClient.has(k)) byClient.set(k, { cliente: x.cliente, jobs: [] });
      byClient.get(k).jobs.push(x);
    }

    const totals = jobs.reduce(
      (acc, x) => {
        const f = figures(x);
        acc.min += x.duracaoMin;
        acc.bruto += f.bruto;
        acc.desconto += f.desconto;
        acc.total += f.total;
        acc.ids.add(clientKey(x.cliente));
        return acc;
      },
      { min: 0, bruto: 0, desconto: 0, total: 0, recebido: 0, pendente: 0, ids: new Set() }
    );
    totals.desconto = 0;
    totals.total = 0;
    for (const pack of byClient.values()) {
      const s = clientBalance(pack.jobs, from, to);
      totals.desconto += s.desconto;
      totals.total += s.total;
      totals.recebido += s.pago;
      totals.pendente += s.pendente;
    }
    totals.recebido = round2(totals.recebido);
    totals.pendente = round2(totals.pendente);
    totals.bruto = round2(totals.bruto);
    totals.desconto = round2(totals.desconto);
    totals.total = round2(totals.total);

    const kpis = $("dashKpis");
    if (kpis) {
      const cells = [
        [fmtHours(totals.min), "Horas trabalhadas", "is-hours"],
        [money(totals.bruto), "Valor bruto", "is-gross"],
        [money(totals.desconto), "Descontos", "is-discount"],
        [money(totals.total), "Total final", "is-total"],
        [money(totals.recebido), "Recebido", "is-in"],
        [money(totals.pendente), "Pendente", "is-out"],
        [String(totals.ids.size), "Clientes atendidos", "is-clients"],
        [String(jobs.length), "Quantidade de serviços", "is-jobs"],
      ];
      kpis.innerHTML = cells
        .map(
          ([v, l, cls]) =>
            `<div class="kpi${cls ? " " + cls : ""}"><b>${esc(v)}</b><span>${esc(l)}</span></div>`
        )
        .join("");
    }

    const clientBody = $("dashClients") && $("dashClients").tBodies[0];
    if (clientBody) {
      const rows = [...byClient.values()].sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
      clientBody.innerHTML = rows.length
        ? rows
            .map((r) => {
              const s = clientBalance(r.jobs, from, to);
              const pendenteTxt = s.credito > 0 ? "Crédito " + money(s.credito) : money(s.pendente);
              const horaTxt = s.horaFica == null ? "—" : money(s.horaFica);
              return `<tr class="is-collapsed" data-key="${esc(clientKey(r.cliente))}">
                <td data-label="Cliente">
                  <span class="cname">${esc(r.cliente)}</span>
                  <button type="button" class="expander" aria-label="Expandir detalhes">▲</button>
                </td>
                <td class="num" data-label="Horas">${esc(fmtHours(s.min))}</td>
                <td class="num" data-label="Desc./h"><input class="mini" data-desc-hora inputmode="decimal" value="${esc(moneyInput(s.descHora))}" placeholder="0" aria-label="Desconto por hora de ${esc(r.cliente)}"></td>
                <td class="num" data-label="Hora fica">${esc(horaTxt)}</td>
                <td class="num" data-label="Desconto">${esc(money(s.desconto))}</td>
                <td class="num" data-label="Total">${esc(money(s.total))}</td>
                <td class="num" data-label="Pago"><span${s.pago > 0 ? ' class="is-paid"' : ""}>${esc(money(s.pago))}</span> <button type="button" class="dash-pay-btn" data-pay aria-label="Registrar pagamentos de ${esc(r.cliente)}">+ Pagamento</button></td>
                <td class="num" data-label="Pendente"><span class="${s.credito > 0 ? "is-credit" : s.pendente > 0 ? "is-open" : s.total > 0 ? "is-settled" : ""}">${esc(pendenteTxt)}</span></td>
              </tr>`;
            })
            .join("")
        : `<tr><td class="empty" colspan="8">Nenhum serviço neste período.</td></tr>`;
      clientBody.querySelectorAll("tr[data-key]").forEach((tr) => {
        const pack = byClient.get(tr.dataset.key);
        if (!pack) return;

        const expander = tr.querySelector(".expander");
        if (expander) {
          const toggle = () => {
            if (window.innerWidth <= 860) {
              tr.classList.toggle("is-collapsed");
              expander.textContent = tr.classList.contains("is-collapsed") ? "▼" : "▲";
            }
          };
          tr.onclick = (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return;
            toggle();
          };
          expander.onclick = (e) => {
            e.stopPropagation();
            toggle();
          };
        }

        const cname = tr.querySelector(".cname");
        if (cname) {
          cname.onclick = (e) => {
            e.stopPropagation();
            if (window.innerWidth <= 860) {
               // no mobile, nome também expande (em vez de filtrar, porque sumiu a seta antes)
               if (expander) expander.click();
               return;
            }
            histCliente = pack.cliente;
            const sel = $("histCliente");
            if (sel) sel.value = histCliente;
            renderDashFromStore();
          };
        }

        const descInput = tr.querySelector("[data-desc-hora]");
        if (descInput) {
          descInput.addEventListener("click", (e) => e.stopPropagation());
          descInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              descInput.blur();
            }
          });
          descInput.addEventListener("change", () => applyHourDiscount(pack.cliente, descInput.value));
        }
        const payButton = tr.querySelector("[data-pay]");
        if (payButton) payButton.addEventListener("click", (e) => {
          e.stopPropagation();
          openPayDialog(pack.cliente, pack.jobs);
        });
      });
    }

    const names = [...new Set(active(list).map((x) => x.cliente))].sort((a, b) =>
      a.localeCompare(b, "pt-BR")
    );
    const sel = $("histCliente");
    if (sel) {
      const current = histCliente;
      sel.innerHTML =
        `<option value="">Todos</option>` +
        names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
      if (current && names.includes(current)) sel.value = current;
      else {
        sel.value = "";
        histCliente = "";
      }
    }

    const cover = jobCover(jobs, from, to);
    const hist = jobs.filter((x) => {
      if (histCliente && !sameClient(x.cliente, histCliente)) return false;
      const estado = (cover.get(x.id) || {}).estado || "pendente";
      if (histPago === "pago" && estado !== "pago") return false;
      if (histPago === "pendente" && estado === "pago") return false;
      return true;
    });
    const histBody = $("dashHist") && $("dashHist").tBodies[0];
    if (histBody) {
      histBody.innerHTML = hist.length
        ? hist
            .map((x) => {
              const f = figures(x);
              const c = cover.get(x.id) || { estado: "pendente", coberto: 0, total: f.total };
              const title = c.estado === "parcial" ? `Entrou ${money(c.coberto)} de ${money(c.total)}` : "";
              return `<tr data-id="${esc(x.id)}">
                <td data-label="Data">${esc(fmtIso(x.data))}</td>
                <td data-label="Cliente">${esc(x.cliente)}</td>
                <td data-label="Horário">${esc(minutesToHHMM(x.inicioMin))}–${esc(minutesToHHMM(x.inicioMin + x.duracaoMin))}</td>
                <td class="num" data-label="Horas">${esc(fmtHours(x.duracaoMin))}</td>
                <td class="num" data-label="Bruto">${esc(money(f.bruto))}</td>
                <td class="num" data-label="Desconto">${esc(money(f.desconto))}</td>
                <td class="num" data-label="Total">${esc(money(f.total))}</td>
                <td data-label="Status">${payBadge(c.estado, title)}</td>
              </tr>`;
            })
            .join("")
        : `<tr><td class="empty" colspan="7">Nenhum serviço neste filtro.</td></tr>`;
      histBody.querySelectorAll("tr[data-id]").forEach((tr) => {
        tr.onclick = async () => {
          const all = await store.all();
          const item = all.find((x) => x.id === tr.dataset.id);
          if (item) openEdit(item);
        };
      });
    }
    paintPayDialog(jobs, false);
  }

  function sharedHourDiscount(items) {
    const rates = new Set(items.map((x) => round2(x.descontoHora || 0)).filter((n) => n > 0));
    if (rates.size !== 1) return 0;
    return [...rates][0];
  }
  function moneyInput(n) {
    if (!(Number(n) > 0)) return "";
    return String(round2(n)).replace(".", ",");
  }
  function clientBalance(items, from, to) {
    const acc = { min: 0, bruto: 0, desconto: 0, total: 0, legado: 0 };
    const rates = new Set();
    for (const x of items) {
      const f = figures(x);
      acc.min += x.duracaoMin;
      acc.bruto += f.bruto;
      acc.desconto += f.desconto;
      acc.total += f.total;
      if (x.pago) acc.legado += f.total;
      let porHora = Math.max(0, Number(x.descontoHora) || 0);
      if (porHora > settings.valorHora) porHora = 0;
      rates.add(round2(porHora));
    }
    const descHora = rates.size === 1 ? [...rates][0] : null;
    const horaFica = descHora == null ? null : round2(Math.max(0, settings.valorHora - descHora));
    const adiantado = items.length
      ? paymentsFor(items[0].cliente, from, to).reduce((s, p) => s + p.valor, 0)
      : 0;
    const pago = round2(acc.legado + adiantado);
    const total = round2(acc.total);
    const saldo = round2(total - pago);
    return {
      min: acc.min,
      bruto: round2(acc.bruto),
      desconto: round2(acc.desconto),
      total,
      descHora,
      horaFica,
      adiantado: round2(adiantado),
      pago,
      pendente: saldo > 0 ? saldo : 0,
      credito: saldo < 0 ? round2(-saldo) : 0,
    };
  }
  async function foldSharedHourDiscount(list, from, to) {
    const groups = new Map();
    for (const x of active(list)) {
      const k = clientKey(x.cliente);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    let changed = false;
    for (const items of groups.values()) {
      const valor = sharedHourDiscount(items);
      if (!(valor > 0)) continue;
      const cliente = items[0].cliente;
      if (!discountsFor(cliente, from, to).length) {
        const today = isoDate(startOfDay(now()));
        discounts.push({
          id: uid(),
          cliente,
          data: today >= from && today <= to ? today : from,
          valor,
          createdAt: new Date().toISOString(),
        });
        changed = true;
      }
      const nowIso = new Date().toISOString();
      for (const item of items) {
        if (!(item.descontoHora > 0)) continue;
        item.descontoHora = 0;
        item.updatedAt = nowIso;
        await store.put(item);
        changed = true;
      }
    }
    if (changed) persistDiscounts();
    return changed;
  }
  function jobCover(jobs, from, to) {
    const map = new Map();
    const groups = new Map();
    for (const x of jobs) {
      const k = clientKey(x.cliente);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    for (const items of groups.values()) {
      let pool = paymentsFor(items[0].cliente, from, to).reduce((s, p) => s + p.valor, 0);
      const ordered = [...items].sort((a, b) => a.data.localeCompare(b.data) || a.inicioMin - b.inicioMin);
      for (const x of ordered) {
        const total = figures(x).total;
        let coberto = 0;
        if (x.pago || total <= 0) coberto = total;
        else {
          coberto = round2(Math.min(total, pool));
          pool = round2(Math.max(0, pool - coberto));
        }
        let estado = "pendente";
        if (coberto >= total - 0.001) estado = "pago";
        else if (coberto > 0) estado = "parcial";
        map.set(x.id, { total, coberto, estado });
      }
    }
    return map;
  }
  function parseMoneyInput(v) {
    const n = Number(String(v).replace(",", "."));
    return Number.isFinite(n) && n > 0 ? round2(n) : 0;
  }
  async function applyHourDiscount(cliente, raw) {
    let n = parseMoneyInput(raw);
    if (n > settings.valorHora) n = round2(settings.valorHora);
    const nowIso = new Date().toISOString();
    const key = clientKey(cliente);
    const all = await store.all();
    for (const item of all) {
      if (item.status !== "ativo" || clientKey(item.cliente) !== key) continue;
      if (round2(item.descontoHora || 0) === n && !(Number(item.descontoHora) > settings.valorHora)) continue;
      item.descontoHora = n;
      item.updatedAt = nowIso;
      await store.put(item);
    }
    render();
  }
  function openPayDialog(cliente, jobs) {
    payTarget = { key: clientKey(cliente), cliente };
    const form = $("payForm");
    if (form) form.valor.value = "";
    const err = $("payErr");
    if (err) err.hidden = true;
    paintPayDialog(jobs, true);
    const dlg = $("payDlg");
    if (dlg && !dlg.open) dlg.showModal();
    if (form) form.valor.focus();
  }
  function paintPayDialog(jobs, resetDate) {
    const dlg = $("payDlg");
    if (!dlg || !dlg.open && !resetDate) return;
    if (!payTarget) return;
    const { from, to, label } = dashBounds();
    const mine = (jobs || []).filter((x) => clientKey(x.cliente) === payTarget.key && inPeriod(x.data, from, to));
    if (dlg.open && !mine.length) {
      dlg.close();
      payTarget = null;
      return;
    }
    const bal = clientBalance(mine, from, to);
    payTarget.total = bal.total;
    payTarget.pago = bal.pago;
    const title = $("payTitle");
    if (title) title.textContent = "Receber — " + payTarget.cliente;
    const summary = $("paySummary");
    if (summary) {
      const saldoTxt = bal.credito > 0 ? "Crédito " + money(bal.credito) : "Pendente " + money(bal.pendente);
      summary.textContent = `${label} · ${fmtIso(from)} – ${fmtIso(to)} · ${fmtHours(bal.min)} · Total ${money(bal.total)} · Pago ${money(bal.pago)} · ${saldoTxt}`;
    }
    const form = $("payForm");
    if (form && resetDate) {
      const today = isoDate(startOfDay(now()));
      form.data.value = today >= from && today <= to ? today : from;
    }
    const list = $("payList");
    const rows = paymentsFor(payTarget.cliente, from, to);
    if (list) {
      list.innerHTML = rows.length
        ? rows
            .map(
              (p) =>
                `<li><span>${esc(fmtIso(p.data))} · ${esc(money(p.valor))}</span><button type="button" class="ghost" data-drop-pay="${esc(p.id)}">Remover</button></li>`
            )
            .join("")
        : `<li class="empty">Nenhum valor neste período.</li>`;
    }
    refreshPayPreview();
  }
  function refreshPayPreview() {
    const preview = $("payPreview");
    const form = $("payForm");
    if (!preview || !form || !payTarget) return;
    const extra = parseMoneyInput(form.valor.value);
    if (!(extra > 0)) {
      preview.textContent = "Escolha uma data dentro do período exibido. Cada lançamento será somado aos pagamentos anteriores.";
      return;
    }
    const saldo = round2((payTarget.total || 0) - (payTarget.pago || 0) - extra);
    if (saldo > 0) preview.textContent = `Depois deste valor, o pendente fica ${money(saldo)}.`;
    else if (saldo < 0) preview.textContent = `Depois deste valor, fica um crédito de ${money(-saldo)} para as próximas horas deste período.`;
    else preview.textContent = "Depois deste valor, o período fica quitado.";
  }
  function openDiscDialog(cliente, jobs) {
    discTarget = { key: clientKey(cliente), cliente };
    const form = $("discForm");
    if (form) form.valor.value = "";
    const err = $("discErr");
    if (err) err.hidden = true;
    paintDiscDialog(jobs, true);
    const dlg = $("discDlg");
    if (dlg && !dlg.open) dlg.showModal();
    if (form) form.valor.focus();
  }
  function paintDiscDialog(jobs, resetDate) {
    const dlg = $("discDlg");
    if (!dlg || (!dlg.open && !resetDate)) return;
    if (!discTarget) return;
    const { from, to, label } = dashBounds();
    const mine = (jobs || []).filter((x) => clientKey(x.cliente) === discTarget.key && inPeriod(x.data, from, to));
    if (dlg.open && !mine.length) {
      dlg.close();
      discTarget = null;
      return;
    }
    const bal = clientBalance(mine, from, to);
    discTarget.bruto = bal.bruto;
    discTarget.desconto = bal.desconto;
    discTarget.total = bal.total;
    discTarget.pago = bal.pago;
    discTarget.pendente = bal.pendente;
    const title = $("discTitle");
    if (title) title.textContent = "Desconto — " + discTarget.cliente;
    const summary = $("discSummary");
    if (summary) {
      summary.textContent = `${label} · ${fmtIso(from)} – ${fmtIso(to)} · ${fmtHours(bal.min)} · Horas ${money(bal.bruto)} · Desconto ${money(bal.desconto)} · Total ${money(bal.total)} · Pendente ${money(bal.pendente)}`;
    }
    const form = $("discForm");
    if (form && resetDate) {
      const today = isoDate(startOfDay(now()));
      form.data.value = today >= from && today <= to ? today : from;
    }
    const list = $("discList");
    const rows = discountsFor(discTarget.cliente, from, to);
    if (list) {
      list.innerHTML = rows.length
        ? rows
            .map(
              (p) =>
                `<li><span>${esc(fmtIso(p.data))} · ${esc(money(p.valor))}</span><button type="button" class="ghost" data-drop-disc="${esc(p.id)}">Remover</button></li>`
            )
            .join("")
        : `<li class="empty">Nenhum desconto neste período.</li>`;
    }
    refreshDiscPreview();
  }
  function refreshDiscPreview() {
    const preview = $("discPreview");
    const form = $("discForm");
    if (!preview || !form || !discTarget) return;
    const extra = parseMoneyInput(form.valor.value);
    if (!(extra > 0)) {
      preview.textContent = "Esse valor sai uma vez do total do período. Não multiplica pelas horas.";
      return;
    }
    const room = round2(Math.max(0, (discTarget.bruto || 0) - (discTarget.desconto || 0)));
    const aplicado = Math.min(extra, room);
    const saldo = round2((discTarget.total || 0) - aplicado - (discTarget.pago || 0));
    if (!(room > 0)) {
      preview.textContent = "Não há mais valor para descontar neste período.";
      return;
    }
    if (extra > room) preview.textContent = `O desconto não passa de ${money(room)}. O pendente fica ${money(Math.max(0, saldo))}.`;
    else if (saldo > 0) preview.textContent = `Depois deste desconto, o pendente fica ${money(saldo)}.`;
    else if (saldo < 0) preview.textContent = `Depois deste desconto, fica um crédito de ${money(-saldo)}.`;
    else preview.textContent = "Depois deste desconto, o pendente fica R$ 0,00.";
  }
  async function renderDashFromStore() {
    renderDash(await store.all());
  }

  function formatWeekTitle(start, end) {
    const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
    if (start.getMonth() === end.getMonth()) {
      return `Semana de ${start.getDate()} a ${end.getDate()} de ${meses[start.getMonth()]}`;
    }
    return `Semana de ${start.getDate()} de ${meses[start.getMonth()]} a ${end.getDate()} de ${meses[end.getMonth()]}`;
  }

  function formatDayTitle(d) {
    const dias = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
    const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
    return `${dias[d.getDay()]}, ${d.getDate()} de ${meses[d.getMonth()]}`;
  }

  function updateSidebarAndLegend(list) {
    const clientsLegend = $("clientsLegend");
    const mobileLegend = $("mobileClientsLegend");
    const totalSemanaEl = $("sidebarTotalSemana");
    const livreAgoraEl = $("sidebarLivreAgora");

    const activeItems = (list || []).filter((x) => x.status === "ativo");
    const clientSet = new Set(activeItems.map((x) => x.cliente));

    const defaultNames = ["Mearim Motos", "Mulek 10", "Claudio Cunha"];
    const namesToShow = [];
    defaultNames.forEach((n) => namesToShow.push(n));
    clientSet.forEach((n) => {
      if (!namesToShow.some((x) => x.toLowerCase() === n.toLowerCase())) {
        namesToShow.push(n);
      }
    });
    const finalLegend = namesToShow.slice(0, 3);
    finalLegend.push("Outros");

    const legendHtml = finalLegend
      .map(
        (name) => `
        <div class="legend-row">
          <span class="legend-circle" style="background: ${colorFor(name)};"></span>
          <span class="legend-text">${esc(name)}</span>
        </div>`
      )
      .join("");

    if (clientsLegend) clientsLegend.innerHTML = legendHtml;
    if (mobileLegend) mobileLegend.innerHTML = legendHtml;

    if (totalSemanaEl) {
      const start = mondayOf(cursor);
      const end = addDays(start, 5);
      const startIso = isoDate(start);
      const endIso = isoDate(end);
      const count = activeItems.filter((x) => x.data >= startIso && x.data <= endIso).length;
      totalSemanaEl.textContent = `${count} ${count === 1 ? "Agendamento" : "Agendamentos"}`;
    }

    if (livreAgoraEl) {
      const n = now();
      const currMin = n.getHours() * 60 + n.getMinutes();
      const hojeIso = isoDate(n);
      const isDom = n.getDay() === 0;

      if (isDom) {
        livreAgoraEl.textContent = "Domingo — Carro parado";
      } else if (currMin < hm("08:30")) {
        livreAgoraEl.textContent = "Livre a partir de 08:30";
      } else if (currMin >= hm("11:30") && currMin < hm("14:00")) {
        livreAgoraEl.textContent = "Intervalo até 14:00";
      } else if (currMin >= hm("18:00")) {
        livreAgoraEl.textContent = "Fim do expediente hoje";
      } else {
        const itemsHoje = activeItems.filter((x) => x.data === hojeIso);
        const busy = itemsHoje.find((x) => currMin >= x.inicioMin && currMin < x.inicioMin + x.duracaoMin);
        if (busy) {
          livreAgoraEl.textContent = `Ocupado até ${minutesToHHMM(busy.inicioMin + busy.duracaoMin)}`;
        } else {
          const diaAbbr = WEEKDAYS_SHORT[weekday(n)];
          const cap = diaAbbr.charAt(0).toUpperCase() + diaAbbr.slice(1);
          livreAgoraEl.textContent = `${cap} ${pad(n.getHours())}:${pad(n.getMinutes())} em diante`;
        }
      }
    }
  }

  function renderDay(list) {
    periodTitle.textContent = formatDayTitle(cursor);
    const iso = isoDate(cursor);
    const wrap = document.createElement("div");
    wrap.className = "day-timeline-view";

    if (!isOpenDay(cursor)) {
      wrap.innerHTML = `<div class="day-closed-card">Domingo — carro parado.</div>`;
      calendarEl.replaceChildren(wrap);
      return;
    }

    const items = onDate(list, iso);
    const morningSlots = [510, 540, 570, 600, 630, 660, 690];
    const afternoonSlots = [840, 870, 900, 930, 960, 990, 1020, 1050];

    const axisCol = document.createElement("div");
    axisCol.className = "timeline-axis";

    const allTimes = [
      ...morningSlots.map((t) => ({ time: t, type: "slot" })),
      { time: 690, type: "break" },
      ...afternoonSlots.map((t) => ({ time: t, type: "slot" })),
    ];

    allTimes.forEach((item, idx) => {
      const node = document.createElement("div");
      node.className = "timeline-node" + (item.type === "break" ? " is-break" : "");
      if (item.type === "break") {
        node.innerHTML = `<span class="time-text">11:30</span><span class="time-dot"></span>`;
      } else {
        node.innerHTML = `<span class="time-text">${minutesToHHMM(item.time)}</span><span class="time-dot"></span>`;
      }
      axisCol.appendChild(node);
    });

    const cardsCol = document.createElement("div");
    cardsCol.className = "timeline-cards";

    // Manhã
    const morningItems = items.filter((x) => x.inicioMin < 720);
    if (morningItems.length > 0) {
      morningItems.forEach((hit) => {
        const card = document.createElement("div");
        card.className = "timeline-card";
        card.style.background = colorFor(hit.cliente);
        card.innerHTML = `
          <div class="card-head">
            <div class="client-ident">
              <span class="client-icon">${iconForClient(hit.cliente)}</span>
              <strong class="client-name">${esc(hit.cliente)}</strong>
            </div>
            <span class="card-status-badge">✔ Confirmado</span>
          </div>
          <div class="card-meta">
            <span class="meta-clock">🕒</span>
            <span>${minutesToHHMM(hit.inicioMin)} – ${minutesToHHMM(hit.inicioMin + hit.duracaoMin)}</span>
          </div>
        `;
        card.onclick = () => openEdit(hit);
        cardsCol.appendChild(card);
      });
    } else {
      const freeMorning = document.createElement("button");
      freeMorning.type = "button";
      freeMorning.className = "timeline-free-btn";
      freeMorning.textContent = "+ Manhã livre (08:30 às 11:30) · Agendar";
      freeMorning.onclick = () => quickBook(iso, 510);
      cardsCol.appendChild(freeMorning);
    }

    // Intervalo de almoço
    const breakCard = document.createElement("div");
    breakCard.className = "timeline-lunch-banner";
    breakCard.innerHTML = `<span class="lunch-fork">🍴</span> Intervalo – 11:30 às 14:00`;
    cardsCol.appendChild(breakCard);

    // Tarde
    const afternoonItems = items.filter((x) => x.inicioMin >= 840);
    if (afternoonItems.length > 0) {
      afternoonItems.forEach((hit) => {
        const card = document.createElement("div");
        card.className = "timeline-card";
        card.style.background = colorFor(hit.cliente);
        card.innerHTML = `
          <div class="card-head">
            <div class="client-ident">
              <span class="client-icon">${iconForClient(hit.cliente)}</span>
              <strong class="client-name">${esc(hit.cliente)}</strong>
            </div>
            <span class="card-status-badge">✔ Confirmado</span>
          </div>
          <div class="card-meta">
            <span class="meta-clock">🕒</span>
            <span>${minutesToHHMM(hit.inicioMin)} – ${minutesToHHMM(hit.inicioMin + hit.duracaoMin)}</span>
          </div>
        `;
        card.onclick = () => openEdit(hit);
        cardsCol.appendChild(card);
      });
    } else {
      const freeAfternoon = document.createElement("button");
      freeAfternoon.type = "button";
      freeAfternoon.className = "timeline-free-btn";
      freeAfternoon.textContent = "+ Tarde livre (14:00 às 18:00) · Agendar";
      freeAfternoon.onclick = () => quickBook(iso, 840);
      cardsCol.appendChild(freeAfternoon);
    }

    wrap.append(axisCol, cardsCol);
    calendarEl.replaceChildren(wrap);
  }

  function renderWeek(list) {
    const start = addDays(cursor, cursor.getDay() === 0 ? 1 : 1 - cursor.getDay());
    const end = addDays(start, 5);
    periodTitle.textContent = formatWeekTitle(start, end);

    const weekWrapper = document.createElement("div");
    weekWrapper.className = "week-wrapper";

    const todayIso = isoDate(startOfDay(now()));
    const days = [];
    for (let i = 0; i < 6; i++) {
      const d = addDays(start, i);
      days.push({
        date: d,
        iso: isoDate(d),
        label: `${WEEKDAYS_SHORT[weekday(d)]} ${d.getDate()}/${pad(d.getMonth() + 1)}`,
        weekdayShort: WEEKDAYS_SHORT[weekday(d)],
        dayNum: `${d.getDate()}/${pad(d.getMonth() + 1)}`,
      });
    }

    // Navegação rápida de dias (Pills no topo para mobile e desktop)
    const daysNav = document.createElement("div");
    daysNav.className = "week-days-nav";
    days.forEach((d, idx) => {
      const pill = document.createElement("button");
      pill.type = "button";
      const dayItems = onDate(list, d.iso);
      const isToday = d.iso === todayIso;
      pill.className = "day-nav-pill" + (isToday ? " is-today" : "") + (dayItems.length ? " has-jobs" : "");
      pill.innerHTML = `
        <span class="pill-name">${d.weekdayShort}</span>
        <span class="pill-date">${d.dayNum}</span>
        <span class="pill-dot"></span>
      `;
      pill.title = `${d.label} (${dayItems.length ? dayItems.length + " agendamento(s)" : "livre"}). Toque para focar, toque no cabeçalho para ver o dia.`;
      pill.onclick = () => {
        daysNav.querySelectorAll(".day-nav-pill").forEach((p) => p.classList.remove("is-active"));
        pill.classList.add("is-active");
        const targetLeft = idx === 0 ? 0 : Math.max(0, 44 + idx * 82 - 50);
        weekCard.scrollTo({ left: targetLeft, behavior: "smooth" });
      };
      pill.ondblclick = () => {
        cursor = d.date;
        view = "dia";
        render();
      };
      daysNav.appendChild(pill);
    });
    weekWrapper.appendChild(daysNav);

    // Dica de rolagem sutil para celular
    const scrollHint = document.createElement("div");
    scrollHint.className = "week-scroll-hint";
    scrollHint.innerHTML = `<span>📅 Seg a Sáb</span><span class="hint-badge">👉 Toque no dia ou deslize</span>`;
    weekWrapper.appendChild(scrollHint);

    const weekCard = document.createElement("div");
    weekCard.className = "week-matrix-card";

    // Sincroniza a pílula ativa conforme o usuário desliza com o dedo
    weekCard.addEventListener("scroll", () => {
      const currentLeft = weekCard.scrollLeft;
      const activeIdx = Math.min(5, Math.max(0, Math.round((currentLeft - 20) / 82)));
      daysNav.querySelectorAll(".day-nav-pill").forEach((p, i) => {
        p.classList.toggle("is-active", i === activeIdx);
      });
    }, { passive: true });

    // 1. Cabeçalho dos dias
    const headRow = document.createElement("div");
    headRow.className = "week-matrix-head";
    const emptyCorner = document.createElement("div");
    emptyCorner.className = "th-time-empty";
    headRow.appendChild(emptyCorner);

    days.forEach((d) => {
      const th = document.createElement("div");
      th.className = "th-day" + (d.iso === todayIso ? " is-today" : "");
      th.innerHTML = `<span class="day-name">${d.weekdayShort}</span><span class="day-date">${d.dayNum}</span>`;
      th.onclick = () => {
        cursor = d.date;
        view = "dia";
        render();
      };
      headRow.appendChild(th);
    });
    weekCard.appendChild(headRow);

    // Definição dos slots
    const morningSlots = [510, 540, 570, 600, 630, 660, 690]; // 08:30 a 11:30 (7 slots)
    const afternoonSlots = [840, 870, 900, 930, 960, 990, 1020, 1050]; // 14:00 a 17:30 (8 slots)

    function renderShift(slotList, shiftClass) {
      const shiftWrap = document.createElement("div");
      shiftWrap.className = "week-shift " + shiftClass;

      // Coluna de horários
      const timeCol = document.createElement("div");
      timeCol.className = "shift-time-col";
      slotList.forEach((t) => {
        const mark = document.createElement("div");
        mark.className = "time-slot-label";
        mark.textContent = minutesToHHMM(t);
        timeCol.appendChild(mark);
      });
      shiftWrap.appendChild(timeCol);

      // 6 Colunas dos dias
      days.forEach((d) => {
        const col = document.createElement("div");
        col.className = "shift-day-col" + (d.iso === todayIso ? " is-today" : "");
        const dayItems = onDate(list, d.iso);
        let coveredUntil = -1;

        slotList.forEach((t, slotIdx) => {
          if (t < coveredUntil) return; // slot coberto pelo card anterior

          const hit = dayItems.find((x) => t >= x.inicioMin && t < x.inicioMin + x.duracaoMin);
          const gridRowStart = slotIdx + 1;

          if (hit) {
            const shiftEndMin = slotList[slotList.length - 1] + SLOT;
            const endCover = Math.min(hit.inicioMin + hit.duracaoMin, shiftEndMin);
            const span = Math.max(1, Math.round((endCover - t) / SLOT));
            coveredUntil = endCover;

            const card = document.createElement("div");
            card.className = "week-event-card";
            card.style.background = colorFor(hit.cliente);
            card.style.gridRow = `${gridRowStart} / span ${span}`;
            card.innerHTML = `
              <div class="event-name">${esc(hit.cliente)}</div>
              <div class="event-time">${minutesToHHMM(hit.inicioMin)} – ${minutesToHHMM(hit.inicioMin + hit.duracaoMin)}</div>
            `;
            card.onclick = () => openEdit(hit);
            col.appendChild(card);
          } else {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "week-chip-free";
            btn.style.gridRow = `${gridRowStart} / span 1`;
            btn.textContent = "Livre";
            btn.title = `Agendar às ${minutesToHHMM(t)}`;
            btn.onclick = () => quickBook(d.iso, t);
            col.appendChild(btn);
          }
        });

        shiftWrap.appendChild(col);
      });

      return shiftWrap;
    }

    // 2. Manhã
    weekCard.appendChild(renderShift(morningSlots, "shift-morning"));

    // 3. Intervalo e controle de ocultar/expandir a tarde
    let afternoonJobsCount = 0;
    days.forEach((d) => {
      const items = onDate(list, d.iso);
      afternoonJobsCount += items.filter((x) => x.inicioMin >= 840).length;
    });

    let isAfternoonHidden = localStorage.getItem("agenda_tarde_oculta") === "1";

    const afternoonShift = renderShift(afternoonSlots, "shift-afternoon");
    if (isAfternoonHidden) {
      afternoonShift.classList.add("is-collapsed");
    }

    const breakBanner = document.createElement("button");
    breakBanner.type = "button";
    breakBanner.className = "week-interval-divider" + (isAfternoonHidden ? " is-collapsed" : "");
    breakBanner.setAttribute("aria-expanded", !isAfternoonHidden);

    const updateBannerContent = () => {
      breakBanner.title = isAfternoonHidden
        ? "Toque para ver a parte da tarde (14:00 às 18:00)"
        : "Toque na seta para ocultar a tarde e ganhar espaço";

      const badgeHtml = afternoonJobsCount > 0
        ? `<span class="afternoon-badge has-jobs">${afternoonJobsCount} agendamento${afternoonJobsCount > 1 ? "s" : ""}</span>`
        : `<span class="afternoon-badge is-empty">Tarde livre</span>`;

      breakBanner.innerHTML = `
        <span class="toggle-arrow" aria-hidden="true">${isAfternoonHidden ? "▶" : "▼"}</span>
        <span class="break-title">☕ 11:30 às 14:00 · Tarde (14h–18h)</span>
        ${badgeHtml}
        <span class="break-hint">${isAfternoonHidden ? "toque p/ abrir" : "toque p/ ocultar"}</span>
      `;
    };
    updateBannerContent();

    breakBanner.onclick = () => {
      isAfternoonHidden = !isAfternoonHidden;
      localStorage.setItem("agenda_tarde_oculta", isAfternoonHidden ? "1" : "0");
      breakBanner.classList.toggle("is-collapsed", isAfternoonHidden);
      breakBanner.setAttribute("aria-expanded", !isAfternoonHidden);
      afternoonShift.classList.toggle("is-collapsed", isAfternoonHidden);
      updateBannerContent();
    };

    weekCard.appendChild(breakBanner);

    // 4. Tarde
    weekCard.appendChild(afternoonShift);

    weekWrapper.appendChild(weekCard);
    calendarEl.replaceChildren(weekWrapper);
  }

  function renderMonth(list) {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    periodTitle.textContent = cursor.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    const first = new Date(y, m, 1);
    const start = addDays(first, -first.getDay());
    const grid = document.createElement("div");
    grid.className = "month";
    WEEKDAYS_SHORT.forEach((n) => {
      const d = document.createElement("div");
      d.className = "dow";
      d.textContent = n;
      grid.appendChild(d);
    });
    const todayIso = isoDate(startOfDay(now()));
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      const iso = isoDate(d);
      const cell = document.createElement("div");
      cell.className = "mday";
      if (d.getMonth() !== m) cell.classList.add("off");
      if (!isOpenDay(d)) cell.classList.add("closed");
      if (iso === todayIso) cell.classList.add("today");
      const n = document.createElement("div");
      n.className = "n";
      n.textContent = d.getDate();
      const ticks = document.createElement("div");
      ticks.className = "ticks";
      onDate(list, iso).slice(0, 3).forEach((x) => {
        const t = document.createElement("div");
        t.className = "tick";
        t.style.background = colorFor(x.cliente);
        t.textContent = `${minutesToHHMM(x.inicioMin)} ${x.cliente}`;
        ticks.appendChild(t);
      });
      cell.append(n, ticks);
      cell.onclick = () => {
        if (!isOpenDay(d)) return;
        cursor = d;
        view = "dia";
        render();
      };
      grid.appendChild(cell);
    }
    calendarEl.replaceChildren(grid);
  }

  function fillDurSelect(sel, current) {
    sel.innerHTML = "";
    for (let m = 30; m <= 240; m += 30) {
      const o = document.createElement("option");
      o.value = String(m);
      o.textContent = m % 60 === 0 ? m / 60 + " h" : m / 60 + " h";
      if (m === 30) o.textContent = "30 min";
      else if (m === 90) o.textContent = "1,5 h";
      else if (m % 60) o.textContent = (m / 60).toString().replace(".", ",") + " h";
      if (m === current) o.selected = true;
      sel.appendChild(o);
    }
  }

  let editing = null;
  function setPagoBtn(on) {
    pagoEditing = !!on;
    const b = $("pagoBtn");
    if (!b) return;
    b.classList.toggle("is-on", pagoEditing);
    b.classList.toggle("is-off", !pagoEditing);
    b.setAttribute("aria-pressed", pagoEditing ? "true" : "false");
    b.textContent = pagoEditing ? "Pago" : "Pendente";
  }
  function refreshEditTotal() {
    if (!editing) return;
    const dur = Number(editForm.duracaoMin.value) || editing.duracaoMin;
    const desc = Number(editForm.desconto.value) || 0;
    const descH = Number(editForm.descontoHora.value) || 0;
    const f = figures({ duracaoMin: dur, desconto: desc, descontoHora: descH, pago: pagoEditing });
    const el = $("editTotal");
    if (el) {
      el.textContent = `${fmtHours(dur)} × ${money(settings.valorHora)} = ${money(f.bruto)} · neste horário ${money(
        Math.max(0, desc)
      )} · desc./h ${money(Math.max(0, descH))} · total ${money(f.total)}`;
    }
  }
  function populateEditClientSelect(currentName) {
    const sel = $("editClienteSelect");
    if (!sel) return;
    const list = activeClients();
    const hasCurrent = list.some((c) => clientKey(c.nome) === clientKey(currentName));
    const opts = [];
    if (currentName && !hasCurrent) {
      opts.push(`<option value="${esc(currentName)}">${esc(currentName)} (não cadastrado)</option>`);
    }
    for (const c of list) {
      const info = clientRateInfo(c);
      const label = info.descontoHora > 0
        ? `${c.nome} (${money(info.horaFica)}/h)`
        : `${c.nome} (${money(info.horaFica)}/h)`;
      opts.push(`<option value="${esc(c.nome)}">${esc(label)}</option>`);
    }
    sel.innerHTML = opts.join("");
    const exact = list.find((c) => clientKey(c.nome) === clientKey(currentName));
    sel.value = exact ? exact.nome : (currentName || (list[0] ? list[0].nome : ""));
    if (editForm && editForm.cliente) editForm.cliente.value = sel.value;
  }

  function openEdit(item) {
    editing = withFinance(item);
    populateEditClientSelect(item.cliente);
    editForm.cliente.value = $("editClienteSelect") ? $("editClienteSelect").value : item.cliente;
    editForm.servico.value = item.servico || "Carro de som";
    editForm.data.value = item.data;
    editForm.inicio.value = minutesToHHMM(item.inicioMin);
    fillDurSelect(editForm.duracaoMin, item.duracaoMin);
    editForm.observacoes.value = item.observacoes || "";
    editForm.desconto.value = editing.desconto ? String(editing.desconto) : "0";
    if (editForm.descontoHora) editForm.descontoHora.value = editing.descontoHora ? String(editing.descontoHora) : "0";
    setPagoBtn(editing.pago);
    refreshEditTotal();
    editErr.hidden = true;
    serieHint.hidden = !item.serieId;
    serieHint.textContent = item.serieId ? "Este horário faz parte de uma série. Ao salvar, cancelar ou excluir, você poderá escolher só este dia ou todos os dias da série." : "";
    $("editTitle").textContent = item.cliente;
    dlg.showModal();
  }

  function fmtDiaCurto(iso) {
    const dt = fromIso(iso);
    const dows = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
    return `${dows[dt.getDay()]} ${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`;
  }

  function formatSeriesPrompt(items, editingItem, verb) {
    const shortDows = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
    const dowOrder = [1, 2, 3, 4, 5, 6, 0];
    const presentDows = new Set(items.map((x) => fromIso(x.data).getDay()));
    const dowTxt = dowOrder.filter((d) => presentDows.has(d)).map((d) => shortDows[d]).join("/");
    const months = [];
    const sorted = [...items].sort((a, b) => a.data.localeCompare(b.data));
    for (const x of sorted) {
      const mName = fromIso(x.data).toLocaleDateString("pt-BR", { month: "long" });
      if (!months.includes(mName)) months.push(mName);
    }
    const monthTxt = months.length === 1
      ? `em ${months[0]}`
      : `em ${months.slice(0, -1).join(", ")} e ${months[months.length - 1]}`;
    const count = items.length;
    const diaAtual = fmtDiaCurto(editingItem.data);
    return `${editingItem.cliente} — série ${dowTxt}, ${count} horários ${monthTxt}. ${verb} só ${diaAtual} ou todos os ${count}?`;
  }

  function chooseSeriesScope({ title, msg, allVariant = "ok", oneLabel = "Só este dia", allLabel = "Todos os dias da série" }) {
    return new Promise((resolve) => {
      const box = $("seriesScopeDlg");
      if (!box) {
        resolve(window.confirm(msg) ? "all" : "one");
        return;
      }
      const titleEl = $("seriesScopeTitle");
      const msgEl = $("seriesScopeMsg");
      const oneBtn = $("seriesOnlyOneBtn");
      const allBtn = $("seriesAllBtn");
      if (titleEl) titleEl.textContent = title || "Só este dia ou todos?";
      if (msgEl) msgEl.textContent = msg || "";
      if (oneBtn) oneBtn.textContent = oneLabel;
      if (allBtn) {
        allBtn.textContent = allLabel;
        allBtn.classList.remove("ok", "warn", "danger");
        allBtn.classList.add(allVariant);
      }
      const onClose = () => {
        const val = box.returnValue || "cancel";
        box.returnValue = "";
        box.removeEventListener("close", onClose);
        resolve(val === "one" || val === "all" ? val : "cancel");
      };
      box.addEventListener("close", onClose);
      box.showModal();
    });
  }

  function quickBook(iso, t) {
    openAddFlow({ presetDay: iso, presetStart: t });
  }

  editForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = e.submitter ? e.submitter.value : "fechar";
    if (!editing) {
      dlg.close();
      return;
    }
    if (v === "fechar") {
      dlg.close();
      return;
    }
    editErr.hidden = true;
    try {
      const list = await store.all();

      if (v === "excluir") {
        const allSeries = editing.serieId
          ? list.filter((x) => x.serieId === editing.serieId)
          : [editing];
        let scope = "one";
        if (editing.serieId && allSeries.length > 1) {
          scope = await chooseSeriesScope({
            title: "Excluir só este dia ou todos?",
            msg: formatSeriesPrompt(allSeries, editing, "Excluir"),
            allVariant: "danger",
          });
          if (scope === "cancel") {
            if (!dlg.open) dlg.showModal();
            return;
          }
        }
        if (scope === "all") {
          const snapshots = allSeries.map((x) => ({ ...x }));
          const paidCount = snapshots.filter((x) => x.pago).length;
          const warn = paidCount > 0
            ? `Atenção: ${paidCount} ${paidCount === 1 ? "dia desta série já está pago" : "dias desta série já estão pagos"}. Excluir tira eles da agenda, mas não apaga o dinheiro que já entrou — confira no Dashboard antes.`
            : "";
          const confirmed = await confirmAction({
            title: "Excluir toda a série?",
            msg: `Vai excluir ${snapshots.length} horários de ${editing.cliente}. Tem certeza?`,
            warn,
            okLabel: "Sim, excluir todos",
          });
          if (!confirmed) {
            if (!dlg.open) dlg.showModal();
            return;
          }
          const clienteNome = editing.cliente;
          for (const item of snapshots) {
            await store.del(item.id, { strict: true });
          }
          editing = null;
          dlg.close();
          render();
          say("ok", `Excluí os ${snapshots.length} horários da série de ${esc(clienteNome)}.`);
          showUndo(`Excluí ${snapshots.length} horários de ${clienteNome}.`, async () => {
            for (const item of snapshots) {
              await store.put(item, { strict: true });
            }
            render();
            say("ok", `Desfiz: voltei os ${snapshots.length} horários de ${esc(clienteNome)}.`);
          });
          return;
        }
        const snapshot = { ...editing };
        const confirmed = await confirmAction({
          title: "Tem certeza que deseja apagar?",
          msg: describeAppt(snapshot),
          warn: apptWarn(snapshot, "apagar"),
          okLabel: "Sim, apagar",
        });
        if (!confirmed) {
          if (!dlg.open) dlg.showModal();
          return;
        }
        await store.del(snapshot.id, { strict: true });
        editing = null;
        dlg.close();
        render();
        say("ok", `Excluí o horário de ${esc(snapshot.cliente)}.`);
        showUndo(`Excluí o horário de ${snapshot.cliente}.`, async () => {
          await store.put(snapshot);
          render();
          say("ok", `Desfiz: voltei o horário de ${esc(snapshot.cliente)}.`);
        });
        return;
      }

      if (v === "cancelar") {
        const activeSeries = editing.serieId
          ? list.filter((x) => x.serieId === editing.serieId && x.status === "ativo")
          : [editing];
        let scope = "one";
        if (editing.serieId && activeSeries.length > 1) {
          scope = await chooseSeriesScope({
            title: "Cancelar só este dia ou todos?",
            msg: formatSeriesPrompt(activeSeries, editing, "Cancelar"),
            allVariant: "warn",
          });
          if (scope === "cancel") {
            if (!dlg.open) dlg.showModal();
            return;
          }
        }
        if (scope === "all") {
          const snapshots = activeSeries.map((x) => ({ ...x }));
          const paidCount = snapshots.filter((x) => x.pago).length;
          const warn = paidCount > 0
            ? `Atenção: ${paidCount} ${paidCount === 1 ? "dia desta série já está pago" : "dias desta série já estão pagos"}. Cancelar tira eles da agenda, mas não apaga o dinheiro que já entrou — confira no Dashboard antes.`
            : "";
          const confirmed = await confirmAction({
            title: "Cancelar toda a série?",
            msg: `Vai cancelar ${snapshots.length} horários de ${editing.cliente}. Tem certeza?`,
            warn,
            okLabel: "Sim, cancelar todos",
          });
          if (!confirmed) {
            if (!dlg.open) dlg.showModal();
            return;
          }
          const clienteNome = editing.cliente;
          const nowIso = new Date().toISOString();
          for (const item of snapshots) {
            await store.put({ ...item, status: "cancelado", updatedAt: nowIso }, { strict: true });
          }
          dlg.close();
          render();
          say("ok", `Cancelei os ${snapshots.length} horários da série de ${esc(clienteNome)}.`);
          showUndo(`Cancelei ${snapshots.length} horários de ${clienteNome}.`, async () => {
            const undoIso = new Date().toISOString();
            for (const item of snapshots) {
              await store.put({ ...item, status: "ativo", updatedAt: undoIso }, { strict: true });
            }
            render();
            say("ok", `Desfiz: voltei os ${snapshots.length} horários de ${esc(clienteNome)} para ativo.`);
          });
          return;
        }
        const snapshot = { ...editing };
        const confirmed = await confirmAction({
          title: "Tem certeza que deseja cancelar?",
          msg: describeAppt(snapshot),
          warn: apptWarn(snapshot, "cancelar"),
          okLabel: "Sim, cancelar",
        });
        if (!confirmed) {
          if (!dlg.open) dlg.showModal();
          return;
        }
        const target = editing;
        target.status = "cancelado";
        target.updatedAt = new Date().toISOString();
        await store.put(target, { strict: true });
        dlg.close();
        render();
        say("ok", `Cancelei ${esc(target.cliente)}.`);
        showUndo(`Cancelei o horário de ${target.cliente}.`, async () => {
          target.status = "ativo";
          target.updatedAt = new Date().toISOString();
          await store.put(target);
          render();
          say("ok", `Desfiz: voltei o horário de ${esc(target.cliente)} para ativo.`);
        });
        return;
      }

      const [hh, mm] = editForm.inicio.value.split(":").map(Number);
      const inicioMin = hh * 60 + mm;
      const duracaoMin = Number(editForm.duracaoMin.value);
      const data = editForm.data.value;
      const day = fromIso(data);
      if (!inWindows(inicioMin, inicioMin + duracaoMin)) {
        editErr.hidden = false;
        editErr.textContent = "Fora da janela 8:30–11:30 / 14:00–18:00.";
        return;
      }

      const cliente = editForm.cliente.value.trim();
      const servico = editForm.servico.value.trim() || "Carro de som";
      const desconto = parseMoneyInput(editForm.desconto.value);
      const descontoHora = parseMoneyInput(editForm.descontoHora ? editForm.descontoHora.value : 0);

      const activeSeries = editing.serieId
        ? list.filter((x) => x.serieId === editing.serieId && x.status === "ativo").sort((a, b) => a.data.localeCompare(b.data))
        : [editing];
      let scope = "one";
      if (editing.serieId && activeSeries.length > 1) {
        scope = await chooseSeriesScope({
          title: "Mudar só este dia ou todos?",
          msg: formatSeriesPrompt(activeSeries, editing, "Mudar"),
          allVariant: "ok",
        });
        if (scope === "cancel") {
          if (!dlg.open) dlg.showModal();
          return;
        }
      }

      if (scope === "all") {
        for (const item of activeSeries) {
          const clash = conflicts(list, { data: item.data, inicioMin, duracaoMin, ignoreId: item.id });
          if (clash.length) {
            editErr.hidden = false;
            editErr.textContent = `Não dá: ${fmtDiaCurto(item.data)} já tem ${clash[0].cliente} às ${minutesToHHMM(clash[0].inicioMin)}.`;
            return;
          }
        }
        const nowIso = new Date().toISOString();
        for (const item of activeSeries) {
          await store.put({
            ...item,
            cliente,
            servico,
            inicioMin,
            duracaoMin,
            descontoHora,
            updatedAt: nowIso,
          }, { strict: true });
        }
        dlg.close();
        render();
        say("ok", `Atualizei os ${activeSeries.length} horários da série de ${esc(cliente)}.`);
        return;
      }

      if (!isOpenDay(day)) {
        editErr.hidden = false;
        editErr.textContent = "Domingo o carro não roda.";
        return;
      }
      const clash = conflicts(list, { data, inicioMin, duracaoMin, ignoreId: editing.id });
      if (clash.length) {
        editErr.hidden = false;
        editErr.textContent = `Choque com ${clash[0].cliente} às ${minutesToHHMM(clash[0].inicioMin)}.`;
        return;
      }
      Object.assign(editing, {
        cliente,
        servico,
        data,
        inicioMin,
        duracaoMin,
        observacoes: editForm.observacoes.value.trim(),
        desconto,
        descontoHora,
        pago: pagoEditing,
        updatedAt: new Date().toISOString(),
      });
      await store.put(editing, { strict: true });
      dlg.close();
      render();
      say("ok", `Salvei ${esc(editing.cliente)}.`);
    } catch (err) {
      editErr.hidden = false;
      editErr.textContent = "Não salvou, tente de novo.";
    }
  });

  function startOptions() {
    const out = [];
    for (const w of WINDOWS) {
      for (let t = w.start; t + SLOT <= w.end; t += SLOT) out.push(t);
    }
    return out;
  }
  function endOptions(start) {
    const w = WINDOWS.find((win) => start >= win.start && start < win.end);
    if (!w) return [];
    const out = [];
    for (let t = start + SLOT; t <= w.end; t += SLOT) out.push(t);
    return out;
  }
  function monthStart(d) {
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }
  function shiftMonth(d, n) {
    return new Date(d.getFullYear(), d.getMonth() + n, 1);
  }
  function monthBounds() {
    const today = startOfDay(now());
    return {
      min: new Date(today.getFullYear(), today.getMonth() - 2, 1),
      max: new Date(today.getFullYear(), today.getMonth() + 14, 1),
    };
  }
  function bookableDays(month) {
    const y = month.getFullYear();
    const m = month.getMonth();
    const last = new Date(y, m + 1, 0).getDate();
    const out = [];
    for (let d = 1; d <= last; d++) {
      const dt = new Date(y, m, d);
      if (!isOpenDay(dt)) continue;
      out.push(isoDate(dt));
    }
    return out;
  }
  function closeAdd() {
    const box = $("addDlg");
    if (box && box.open) box.close();
    addWaitName = false;
    const inlineBox = $("inlineNewClientBox");
    if (inlineBox) inlineBox.hidden = true;
    if (cmd) cmd.placeholder = CMD_PLACEHOLDER;
  }
  function openAddFlow({ presetDay = null, presetStart = null } = {}) {
    closeAdd();
    addState.cliente = "";
    addState.clientObj = null;
    addState.days = new Set(presetDay ? [presetDay] : []);
    addState.presetStart = presetStart;
    addState.step = "cliente";
    addState.month = monthStart(presetDay ? fromIso(presetDay) : startOfDay(now()));
    const searchEl = $("pickClientSearch");
    if (searchEl) searchEl.value = "";
    const inlineBox = $("inlineNewClientBox");
    if (inlineBox) inlineBox.hidden = true;
    const inlineErr = $("inlineClientErr");
    if (inlineErr) inlineErr.hidden = true;
    paintAdd();
    const box = $("addDlg");
    if (box && !box.open) box.showModal();
    if (searchEl) searchEl.focus();
  }
  function beginAddCliente() {
    openAddFlow();
  }
  function openAddCalendar(cliente) {
    const matched = findClientByName(cliente);
    addState.cliente = matched ? matched.nome : cliente;
    addState.clientObj = matched || null;
    addState.days = new Set();
    addState.presetStart = null;
    addState.step = "dias";
    addState.month = monthStart(startOfDay(now()));
    paintAdd();
    const box = $("addDlg");
    if (box && !box.open) box.showModal();
  }
  function addParsed() {
    const form = $("addForm");
    const inicioMin = Number(form.inicio.value);
    const fim = Number(form.fim.value);
    const duracaoMin = fim - inicioMin;
    const matched = addState.clientObj || findClientByName(addState.cliente);
    const slots = [...addState.days].sort().map((data) => ({
      data,
      date: fromIso(data),
      inicioMin,
      duracaoMin,
    }));
    return {
      cliente: matched ? matched.nome : addState.cliente,
      clientObj: matched || null,
      descontoHora: matched ? clientEffectiveDiscount(matched) : 0,
      servico: "Carro de som",
      missing: [],
      slots,
      durationAssumed: false,
    };
  }
  function paintPickClientList() {
    const listEl = $("pickClientList");
    const searchEl = $("pickClientSearch");
    const toggleBtn = $("pickNewClientToggle");
    if (!listEl) return;
    const q = stripAccents(String(searchEl ? searchEl.value : "").toLowerCase()).trim();
    const all = activeClients();
    const filtered = q
      ? all.filter((c) => stripAccents(c.nome.toLowerCase()).includes(q))
      : all;

    if (filtered.length) {
      listEl.innerHTML = filtered
        .map((c) => {
          const info = clientRateInfo(c);
          const sel = clientKey(addState.cliente) === clientKey(c.nome);
          const rateTxt = info.descontoHora > 0
            ? `${money(info.horaFica)}/h (desc. ${money(info.descontoHora)})`
            : `${money(info.horaFica)}/h`;
          return `<button type="button" class="pick-client-item${sel ? " is-selected" : ""}" data-pick-client="${esc(c.id)}">
            <span class="pick-client-left">
              <span class="client-card-dot" style="background:${esc(c.cor || "#10b981")};"></span>
              <span class="pick-client-name">${esc(c.nome)}</span>
            </span>
            <span class="client-rate-pill${info.descontoHora > 0 ? " has-discount" : ""}">${esc(rateTxt)}</span>
          </button>`;
        })
        .join("");
    } else {
      listEl.innerHTML = `<p class="hint" style="margin:6px 0;">Nenhum cliente encontrado com esse nome.</p>`;
    }

    if (toggleBtn) {
      const typed = String(searchEl ? searchEl.value : "").trim();
      const exactMatch = typed && all.some((c) => clientKey(c.nome) === clientKey(typed));
      toggleBtn.textContent = typed && !exactMatch
        ? `+ Cadastrar "${typed}" agora`
        : "+ Cadastrar novo cliente";
    }
  }
  function fillEndOptions(prefer) {
    const form = $("addForm");
    if (!form) return;
    const start = Number(form.inicio.value);
    const ends = endOptions(start);
    const keep = prefer != null ? prefer : Number(form.fim.value);
    form.fim.innerHTML = ends.map((t) => `<option value="${t}">${minutesToHHMM(t)}</option>`).join("");
    form.fim.value = String(ends.includes(keep) ? keep : ends[0] || "");
  }
  function fillAddTimes() {
    const form = $("addForm");
    if (!form) return;
    const desiredStart = addState.presetStart != null ? addState.presetStart : (Number(form.inicio.value) || hm("08:30"));
    form.inicio.innerHTML = startOptions().map((t) => `<option value="${t}">${minutesToHHMM(t)}</option>`).join("");
    form.inicio.value = [...form.inicio.options].some((o) => Number(o.value) === desiredStart)
      ? String(desiredStart)
      : String(hm("08:30"));
    const keepEnd = addState.presetStart != null ? addState.presetStart + 60 : (Number(form.fim.value) || hm("09:30"));
    fillEndOptions(keepEnd);
  }
  function paintAddCal() {
    const cal = $("addCal");
    if (!cal) return;
    const { min, max } = monthBounds();
    const month = addState.month;
    const label = month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    const y = month.getFullYear();
    const m = month.getMonth();
    const firstDow = (new Date(y, m, 1).getDay() + 6) % 7;
    const last = new Date(y, m + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push("<span></span>");
    for (let d = 1; d <= last; d++) {
      const dt = new Date(y, m, d);
      const iso = isoDate(dt);
      const shut = !isOpenDay(dt);
      const on = addState.days.has(iso);
      cells.push(
        `<button type="button" class="pick-day${on ? " is-on" : ""}" data-day="${iso}"${shut ? " disabled" : ""} aria-pressed="${on ? "true" : "false"}">${d}</button>`
      );
    }
    const bookable = bookableDays(month);
    const allOn = bookable.length > 0 && bookable.every((d) => addState.days.has(d));
    const monthBtn = $("addMonth");
    if (monthBtn) monthBtn.textContent = allOn ? "Limpar o mês" : "Mês todo";
    cal.innerHTML = `<div class="pick-cal">
      <div class="pick-nav">
        <button type="button" data-month="-1"${month <= min ? " disabled" : ""} aria-label="Mês anterior">‹</button>
        <strong>${esc(label)}</strong>
        <button type="button" data-month="1"${month >= max ? " disabled" : ""} aria-label="Próximo mês">›</button>
      </div>
      <div class="pick-grid">
        ${["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((d) => `<span class="pick-dow">${d}</span>`).join("")}
        ${cells.join("")}
      </div>
      <p class="pick-count">${addState.days.size ? `${addState.days.size} ${addState.days.size === 1 ? "dia marcado" : "dias marcados"}` : "Nenhum dia marcado."}</p>
    </div>`;
  }
  function paintAdd() {
    const err = $("addErr");
    if (err) err.hidden = true;
    const onClient = addState.step === "cliente";
    const onDays = addState.step === "dias";
    const onTime = addState.step === "horario";
    const clientStep = $("addClientStep");
    const time = $("addTime");
    const cal = $("addCal");
    const monthBtn = $("addMonth");
    const next = $("addNext");
    const back = $("addBack");
    const closeBtn = $("addClose");
    const title = $("addTitle");
    const lead = $("addLead");
    if (clientStep) clientStep.hidden = !onClient;
    if (time) time.hidden = !onTime;
    if (cal) cal.hidden = !onDays;
    if (monthBtn) monthBtn.hidden = !onDays;
    if (closeBtn) closeBtn.hidden = onClient;
    if (title) title.textContent = onClient ? "Qual cliente?" : onDays ? "Quais dias?" : "Qual horário?";
    if (back) back.textContent = onClient ? "Fechar" : "Voltar";
    if (onClient) {
      if (lead) lead.textContent = "Toque em um cliente da lista ou cadastre um novo sem sair daqui.";
      if (next) {
        next.textContent = "Próximo";
        next.disabled = !addState.cliente;
      }
      paintPickClientList();
      return;
    }
    if (onDays) {
      const info = clientRateInfo(addState.clientObj || findClientByName(addState.cliente));
      if (lead) lead.textContent = `${addState.cliente} (${money(info.horaFica)}/h). Marca os dias — pode ser ontem, se esqueceu. Domingo fica de fora.`;
      if (next) {
        next.textContent = "Próximo";
        next.disabled = addState.days.size === 0;
      }
      paintAddCal();
      return;
    }
    if (lead) lead.textContent = `${addState.cliente}. O mesmo horário vale em cada dia marcado.`;
    if (next) next.textContent = "Marcar";
    fillAddTimes();
    refreshAddHint();
  }
  async function refreshAddHint() {
    const hint = $("addTimeHint");
    const priceBadge = $("addPriceBadge");
    const next = $("addNext");
    const err = $("addErr");
    if (!hint || addState.step !== "horario") return;
    const form = $("addForm");
    const inicioMin = Number(form.inicio.value);
    const fim = Number(form.fim.value);
    const matched = addState.clientObj || findClientByName(addState.cliente);
    const info = clientRateInfo(matched);
    if (priceBadge) {
      const durH = fim > inicioMin ? (fim - inicioMin) / 60 : 0;
      const totalDia = round2(durH * info.horaFica);
      const descTxt = info.descontoHora > 0 ? ` · Desc. ${money(info.descontoHora)}/h aplicado automaticamente` : "";
      priceBadge.textContent = `${addState.cliente} · ${money(info.horaFica)}/h${descTxt}${durH > 0 ? ` · ${fmtHours(fim - inicioMin)} = ${money(totalDia)}/dia` : ""}`;
    }
    if (!endOptions(inicioMin).includes(fim)) {
      hint.textContent = "O fim fica na mesma parte do dia, sem atravessar o almoço.";
      if (next) next.disabled = true;
      return;
    }
    let list;
    try {
      list = await store.all();
    } catch {
      hint.textContent = "A agenda ainda está abrindo.";
      if (next) next.disabled = true;
      return;
    }
    const split = splitSlots(list, addParsed());
    const faixa = `${minutesToHHMM(inicioMin)}–${minutesToHHMM(fim)}`;
    const bits = [`${faixa} em ${split.ok.length} ${split.ok.length === 1 ? "dia livre" : "dias livres"}.`];
    if (split.blocked.length) bits.push(`${split.blocked.length} ${split.blocked.length === 1 ? "dia não entra" : "dias não entram"}.`);
    if (split.already.length) bits.push(`${split.already.length} já estavam com esse cliente.`);
    hint.textContent = bits.join(" ");
    if (next) next.disabled = split.ok.length === 0;
    if (!err) return;
    if (split.ok.length === 0) {
      err.hidden = false;
      err.textContent = split.blocked
        .slice(0, 3)
        .map((b) => (b.owner ? `${fmtLong(fromIso(b.s.data))} já está com ${b.owner}.` : `${fmtLong(fromIso(b.s.data))} não cabe nesse horário.`))
        .join(" ");
    } else err.hidden = true;
  }

  const addClienteBtn = $("addClienteBtn");
  if (addClienteBtn) addClienteBtn.addEventListener("click", beginAddCliente);
  const addCal = $("addCal");
  if (addCal) {
    addCal.addEventListener("click", (e) => {
      const monthBtn = e.target.closest("[data-month]");
      if (monthBtn && !monthBtn.disabled) {
        addState.month = shiftMonth(addState.month, Number(monthBtn.dataset.month));
        paintAddCal();
        return;
      }
      const day = e.target.closest("[data-day]");
      if (!day || day.disabled) return;
      if (addState.days.has(day.dataset.day)) addState.days.delete(day.dataset.day);
      else addState.days.add(day.dataset.day);
      paintAdd();
    });
  }
  const addMonthBtn = $("addMonth");
  if (addMonthBtn) {
    addMonthBtn.addEventListener("click", () => {
      const days = bookableDays(addState.month);
      const err = $("addErr");
      if (!days.length) {
        if (err) {
          err.hidden = false;
          err.textContent = "Esse mês não tem dia útil.";
        }
        return;
      }
      const allOn = days.every((d) => addState.days.has(d));
      for (const d of days) {
        if (allOn) addState.days.delete(d);
        else addState.days.add(d);
      }
      paintAdd();
    });
  }
  const addBack = $("addBack");
  if (addBack) {
    addBack.addEventListener("click", () => {
      if (addState.step === "horario") {
        addState.step = "dias";
        paintAdd();
        return;
      }
      if (addState.step === "dias") {
        addState.step = "cliente";
        paintAdd();
        return;
      }
      closeAdd();
    });
  }
  const addCloseBtn = $("addClose");
  if (addCloseBtn) addCloseBtn.addEventListener("click", closeAdd);

  const pickClientSearch = $("pickClientSearch");
  if (pickClientSearch) {
    pickClientSearch.addEventListener("input", () => paintPickClientList());
  }
  const pickClientList = $("pickClientList");
  if (pickClientList) {
    pickClientList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pick-client]");
      if (!btn) return;
      const found = clients.find((c) => c.id === btn.dataset.pickClient);
      if (!found) return;
      addState.cliente = found.nome;
      addState.clientObj = found;
      addState.step = addState.presetStart != null && addState.days.size > 0 ? "horario" : "dias";
      paintAdd();
    });
  }
  const pickNewClientToggle = $("pickNewClientToggle");
  const inlineNewClientBox = $("inlineNewClientBox");
  if (pickNewClientToggle && inlineNewClientBox) {
    pickNewClientToggle.addEventListener("click", () => {
      const opening = inlineNewClientBox.hidden;
      inlineNewClientBox.hidden = !opening;
      if (opening) {
        const searchVal = String(pickClientSearch ? pickClientSearch.value : "").trim();
        const nomeEl = $("inlineClientNome");
        if (nomeEl) {
          nomeEl.value = searchVal;
          nomeEl.focus();
        }
        const whatsEl = $("inlineClientWhats");
        if (whatsEl) whatsEl.value = "";
        const valorEl = $("inlineClientValor");
        if (valorEl) valorEl.value = String(settings.valorHora || DEFAULT_RATE);
        const descEl = $("inlineClientDesc");
        if (descEl) descEl.value = "0";
        const corEl = $("inlineClientCor");
        if (corEl) corEl.value = CLIENT_SWATCHES[clients.length % CLIENT_SWATCHES.length];
        const errEl = $("inlineClientErr");
        if (errEl) errEl.hidden = true;
      }
    });
  }
  const inlineClientCancel = $("inlineClientCancel");
  if (inlineClientCancel && inlineNewClientBox) {
    inlineClientCancel.addEventListener("click", () => {
      inlineNewClientBox.hidden = true;
    });
  }
  const inlineClientSave = $("inlineClientSave");
  if (inlineClientSave) {
    inlineClientSave.addEventListener("click", async () => {
      const errEl = $("inlineClientErr");
      const nome = String($("inlineClientNome") ? $("inlineClientNome").value : "").trim();
      const whatsapp = String($("inlineClientWhats") ? $("inlineClientWhats").value : "").trim();
      const cor = String($("inlineClientCor") ? $("inlineClientCor").value : "#10b981").trim() || "#10b981";
      const valor_hora = parseMoneyInput($("inlineClientValor") ? $("inlineClientValor").value : DEFAULT_RATE) || DEFAULT_RATE;
      const desconto_hora = parseMoneyInput($("inlineClientDesc") ? $("inlineClientDesc").value : 0);
      if (nome.length < 2) {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = "Digite o nome do cliente.";
        }
        return;
      }
      try {
        if (errEl) errEl.hidden = true;
        inlineClientSave.disabled = true;
        const saved = await clientsStore.save({ nome, whatsapp, cor, valor_hora, desconto_hora, ativo: true }, false);
        if (inlineNewClientBox) inlineNewClientBox.hidden = true;
        addState.cliente = saved.nome;
        addState.clientObj = saved;
        addState.step = addState.presetStart != null && addState.days.size > 0 ? "horario" : "dias";
        renderClients();
        paintAdd();
      } catch (err) {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = err.message || "Erro ao salvar cliente.";
        }
      } finally {
        inlineClientSave.disabled = false;
      }
    });
  }

  const editClienteSelect = $("editClienteSelect");
  if (editClienteSelect) {
    editClienteSelect.addEventListener("change", () => {
      const chosenName = editClienteSelect.value;
      if (editForm && editForm.cliente) editForm.cliente.value = chosenName;
      const matched = findClientByName(chosenName);
      if (matched && editForm && editForm.descontoHora) {
        editForm.descontoHora.value = String(clientEffectiveDiscount(matched));
      }
      refreshEditTotal();
    });
  }
  const editNewClientBtn = $("editNewClientBtn");
  if (editNewClientBtn) {
    editNewClientBtn.addEventListener("click", () => {
      openClientDialog(null, (saved) => {
        populateEditClientSelect(saved.nome);
        if (editForm && editForm.cliente) editForm.cliente.value = saved.nome;
        if (editForm && editForm.descontoHora) {
          editForm.descontoHora.value = String(clientEffectiveDiscount(saved));
        }
        refreshEditTotal();
      });
    });
  }

  function renderClients() {
    const listEl = $("clientsList");
    const badgeEl = $("clientsCountBadge");
    const searchEl = $("clientSearch");
    const all = activeClients();
    if (badgeEl) badgeEl.textContent = String(all.length);
    if (!listEl) return;
    const q = stripAccents(String(searchEl ? searchEl.value : "").toLowerCase()).trim();
    const filtered = q
      ? all.filter((c) => stripAccents(c.nome.toLowerCase()).includes(q) || String(c.whatsapp || "").includes(q))
      : all;
    if (!filtered.length) {
      listEl.innerHTML = `<div class="clients-empty">${
        all.length ? "Nenhum cliente encontrado para essa busca." : "Nenhum cliente cadastrado ainda. Toque em + Novo cliente."
      }</div>`;
      return;
    }
    listEl.innerHTML = filtered
      .map((c) => {
        const info = clientRateInfo(c);
        const rateTxt = info.descontoHora > 0
          ? `${money(info.horaFica)}/h · Desc. ${money(info.descontoHora)}/h`
          : `${money(info.horaFica)}/h`;
        const whatsTxt = c.whatsapp ? `📱 ${esc(c.whatsapp)}` : "Sem WhatsApp";
        return `<button type="button" class="client-card" data-client-id="${esc(c.id)}">
          <span class="client-card-dot" style="background:${esc(c.cor || "#10b981")};"></span>
          <span class="client-card-body">
            <span class="client-card-name">${esc(c.nome)}</span>
            <span class="client-card-meta">
              <span class="client-rate-pill${info.descontoHora > 0 ? " has-discount" : ""}">${esc(rateTxt)}</span>
              <span>${whatsTxt}</span>
            </span>
          </span>
          <span class="client-card-arrow" aria-hidden="true">›</span>
        </button>`;
      })
      .join("");
  }

  function renderClientSwatches(selectedColor) {
    const wrap = $("clientColorSwatches");
    const form = $("clientForm");
    if (!wrap || !form) return;
    const current = selectedColor || CLIENT_SWATCHES[0];
    form.cor.value = current;
    wrap.innerHTML = CLIENT_SWATCHES.map(
      (hex) =>
        `<button type="button" class="color-swatch${hex.toLowerCase() === current.toLowerCase() ? " is-on" : ""}" data-swatch="${hex}" style="background:${hex};" aria-label="Cor ${hex}" aria-pressed="${hex.toLowerCase() === current.toLowerCase() ? "true" : "false"}"></button>`
    ).join("");
  }

  function refreshClientRatePreview() {
    const form = $("clientForm");
    const preview = $("clientRatePreview");
    if (!form || !preview) return;
    const valor = Math.max(0, round2(Number(String(form.valor_hora.value).replace(",", ".")) || 0));
    const desc = Math.max(0, round2(Number(String(form.desconto_hora.value).replace(",", ".")) || 0));
    const fica = Math.max(0, round2(valor - desc));
    preview.textContent = desc > 0
      ? `Hora fica: ${money(fica)}/h (${money(valor)} − ${money(desc)} de desconto)`
      : `Hora fica: ${money(fica)}/h (sem desconto)`;
  }

  function openClientDialog(client = null, onSaved = null) {
    editingClient = client ? { ...client } : null;
    onClientSavedCallback = typeof onSaved === "function" ? onSaved : null;
    const form = $("clientForm");
    const title = $("clientDlgTitle");
    const delBtn = $("clientDeleteBtn");
    const errEl = $("clientErr");
    const box = $("clientDlg");
    if (!form || !box) return;
    if (errEl) errEl.hidden = true;
    if (title) title.textContent = editingClient ? "Editar cliente" : "Novo cliente";
    form.nome.value = editingClient ? editingClient.nome : "";
    form.whatsapp.value = editingClient ? (editingClient.whatsapp || "") : "";
    form.valor_hora.value = editingClient ? String(editingClient.valor_hora) : String(settings.valorHora || DEFAULT_RATE);
    form.desconto_hora.value = editingClient ? String(editingClient.desconto_hora || 0) : "0";
    renderClientSwatches(editingClient ? editingClient.cor : CLIENT_SWATCHES[clients.length % CLIENT_SWATCHES.length]);
    refreshClientRatePreview();
    if (delBtn) delBtn.hidden = !editingClient;
    if (!box.open) box.showModal();
    form.nome.focus();
  }

  function confirmAction({ title, msg, warn = "", okLabel = "Sim, apagar" }) {
    return new Promise((resolve) => {
      const box = $("confirmDlg");
      if (!box) {
        resolve(window.confirm(msg));
        return;
      }
      const titleEl = $("confirmTitle");
      const msgEl = $("confirmMsg");
      const warnEl = $("confirmWarn");
      const okBtn = $("confirmOkBtn");
      if (titleEl) titleEl.textContent = title || "Tem certeza que deseja apagar?";
      if (msgEl) msgEl.textContent = msg || "";
      if (warnEl) {
        warnEl.hidden = !warn;
        warnEl.textContent = warn || "";
      }
      if (okBtn) okBtn.textContent = okLabel;
      const onClose = () => {
        const confirmed = box.returnValue === "confirm";
        box.returnValue = "";
        box.removeEventListener("close", onClose);
        resolve(confirmed);
      };
      box.addEventListener("close", onClose);
      box.showModal();
    });
  }

  function describeAppt(item) {
    const d = fromIso(item.data);
    const dia = WEEKDAYS[d.getDay()];
    const ddmm = `${item.data.slice(8, 10)}/${item.data.slice(5, 7)}`;
    const ini = minutesToHHMM(item.inicioMin);
    const fim = minutesToHHMM(item.inicioMin + item.duracaoMin);
    const total = figures(withFinance(item)).total;
    return `${item.cliente} — ${dia} ${ddmm}, ${ini}–${fim}, ${fmtHours(item.duracaoMin)}, ${money(total)}`;
  }

  function apptWarn(item, verb) {
    const warns = [];
    if (item.serieId) {
      warns.push(
        `Este horário faz parte de uma série (ex.: seg/qua/sex). Vai ${verb} SÓ este dia. Os outros dias continuam.`
      );
    }
    if (item.pago === true) {
      warns.push(
        `Atenção: este horário está marcado como pago. ${verb === "cancelar" ? "Cancelar" : "Apagar"} tira ele da agenda, mas não apaga o dinheiro que já entrou — confira no Dashboard antes.`
      );
    }
    return warns.join(" ");
  }

  let undoTimer = null;
  function showUndo(text, onUndo) {
    const bar = $("undoBar");
    const txt = $("undoText");
    const btn = $("undoBtn");
    if (!bar || !txt || !btn) return;
    if (undoTimer) {
      clearTimeout(undoTimer);
      undoTimer = null;
    }
    txt.textContent = text;
    btn.onclick = () => {
      if (undoTimer) {
        clearTimeout(undoTimer);
        undoTimer = null;
      }
      bar.hidden = true;
      onUndo();
    };
    bar.hidden = false;
    undoTimer = setTimeout(() => {
      undoTimer = null;
      bar.hidden = true;
    }, 10000);
  }

  const clientSearchEl = $("clientSearch");
  if (clientSearchEl) clientSearchEl.addEventListener("input", () => renderClients());

  const btnNovoCliente = $("btnNovoCliente");
  if (btnNovoCliente) btnNovoCliente.addEventListener("click", () => openClientDialog(null));

  const clientsListEl = $("clientsList");
  if (clientsListEl) {
    clientsListEl.addEventListener("click", (e) => {
      const card = e.target.closest("[data-client-id]");
      if (!card) return;
      const found = clients.find((c) => c.id === card.dataset.clientId);
      if (found) openClientDialog(found);
    });
  }

  const clientColorSwatches = $("clientColorSwatches");
  if (clientColorSwatches) {
    clientColorSwatches.addEventListener("click", (e) => {
      const sw = e.target.closest("[data-swatch]");
      if (!sw) return;
      renderClientSwatches(sw.dataset.swatch);
    });
  }

  const clientForm = $("clientForm");
  if (clientForm) {
    clientForm.valor_hora.addEventListener("input", refreshClientRatePreview);
    clientForm.desconto_hora.addEventListener("input", refreshClientRatePreview);
    clientForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = $("clientErr");
      const nome = String(clientForm.nome.value || "").trim();
      const whatsapp = String(clientForm.whatsapp.value || "").trim();
      const cor = String(clientForm.cor.value || "#10b981").trim() || "#10b981";
      const valor_hora = Math.max(0, round2(Number(String(clientForm.valor_hora.value).replace(",", ".")) || 0));
      const desconto_hora = Math.max(0, round2(Number(String(clientForm.desconto_hora.value).replace(",", ".")) || 0));
      if (nome.length < 2) {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = "Digite o nome do cliente.";
        }
        return;
      }
      if (desconto_hora > valor_hora) {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = "O desconto por hora não pode ser maior que o valor da hora.";
        }
        return;
      }
      try {
        if (errEl) errEl.hidden = true;
        const isUpdate = !!editingClient;
        const payload = isUpdate
          ? { ...editingClient, nome, whatsapp, cor, valor_hora, desconto_hora }
          : { nome, whatsapp, cor, valor_hora, desconto_hora, ativo: true };
        const saved = await clientsStore.save(payload, isUpdate);
        const box = $("clientDlg");
        if (box && box.open) box.close();
        const cb = onClientSavedCallback;
        onClientSavedCallback = null;
        editingClient = null;
        render();
        if (cb) cb(saved);
      } catch (err) {
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = err.message || "Erro ao salvar cliente.";
        }
      }
    });
  }

  const clientCloseBtn = $("clientCloseBtn");
  if (clientCloseBtn) {
    clientCloseBtn.addEventListener("click", () => {
      const box = $("clientDlg");
      if (box && box.open) box.close();
      editingClient = null;
      onClientSavedCallback = null;
    });
  }

  const clientDeleteBtn = $("clientDeleteBtn");
  if (clientDeleteBtn) {
    clientDeleteBtn.addEventListener("click", async () => {
      if (!editingClient) return;
      const target = editingClient;
      const todayIso = isoDate(startOfDay(now()));
      const allAppts = await store.all();
      const futureJobs = active(allAppts).filter(
        (x) => clientKey(x.cliente) === clientKey(target.nome) && x.data >= todayIso
      );
      const warn = futureJobs.length
        ? `Atenção: "${target.nome}" ainda tem ${futureJobs.length} ${futureJobs.length === 1 ? "agendamento futuro" : "agendamentos futuros"} na agenda! Apagar o cadastro não apaga os horários, mas o cliente sai da lista.`
        : "";
      const confirmed = await confirmAction({
        title: "Tem certeza que deseja apagar?",
        msg: `Deseja apagar "${target.nome}" da sua lista de clientes?`,
        warn,
        okLabel: "Sim, apagar",
      });
      if (!confirmed) return;
      try {
        await clientsStore.remove(target.id);
        const box = $("clientDlg");
        if (box && box.open) box.close();
        editingClient = null;
        render();
      } catch (err) {
        const errEl = $("clientErr");
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = err.message || "Não foi possível excluir o cliente.";
        }
      }
    });
  }

  const addForm = $("addForm");
  if (addForm) {
    addForm.inicio.addEventListener("change", () => {
      fillEndOptions();
      refreshAddHint();
    });
    addForm.fim.addEventListener("change", () => refreshAddHint());
    addForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        if (addState.step === "cliente") {
          if (!addState.cliente) return;
          addState.step = addState.presetStart != null && addState.days.size > 0 ? "horario" : "dias";
          paintAdd();
          return;
        }
        if (addState.step === "dias") {
          if (!addState.days.size) return;
          addState.step = "horario";
          paintAdd();
          return;
        }
        const parsed = addParsed();
        const split = splitSlots(await store.all(), parsed);
        if (!split.ok.length) {
          await refreshAddHint();
          return;
        }
        const nextBtn = $("addNext");
        const errEl = $("addErr");
        if (errEl) errEl.hidden = true;
        if (nextBtn) {
          nextBtn.disabled = true;
          nextBtn.textContent = "Salvando...";
        }
        try {
          await doBook(parsed, { strict: true });
          closeAdd();
        } catch (saveErr) {
          if (errEl) {
            errEl.hidden = false;
            errEl.textContent = "Não salvou, tente de novo.";
          }
          if (nextBtn) {
            nextBtn.disabled = false;
            nextBtn.textContent = "Marcar";
          }
        }
      } catch (err) {
        const errEl = $("addErr");
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = "Não salvou, tente de novo.";
        }
        const nextBtn = $("addNext");
        if (nextBtn) {
          nextBtn.disabled = false;
          nextBtn.textContent = "Marcar";
        }
      }
    });
  }

  $("cmdForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = cmd.value.trim();
    if (!text) return;
    sayMe(text);
    cmd.value = "";
    try {
      if (addWaitName) {
        const nome = sanitizeClient(text) || text.trim();
        if (!nome || nome.length < 2) {
          addWaitName = true;
          say("ok", "Não peguei o nome. Ex.: Mearim Motos.");
          return;
        }
        addWaitName = false;
        cmd.placeholder = CMD_PLACEHOLDER;
        openAddCalendar(nome);
        return;
      }
      if (await continuePending(text)) return;
      await runCommand(text);
    } catch (err) {
      say("bad", "Erro ao entender: " + esc(err.message));
    }
  });

  $("prevBtn").onclick = () => {
    if (view === "dia") cursor = addDays(cursor, -1);
    else if (view === "semana") cursor = addDays(cursor, -7);
    else cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1);
    render();
  };
  $("nextBtn").onclick = () => {
    if (view === "dia") cursor = addDays(cursor, 1);
    else if (view === "semana") cursor = addDays(cursor, 7);
    else cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    render();
  };
  $("hojeBtn").onclick = () => {
    cursor = startOfDay(now());
    render();
  };
  document.querySelectorAll(".views button").forEach((b) => {
    b.onclick = () => {
      view = b.dataset.view;
      render();
    };
  });
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    });
  }

  document.querySelectorAll(".tab").forEach((b) => {
    b.onclick = () => {
      const panel = b.dataset.panel;
      document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("is-on", x.dataset.panel === panel));
      const layout = document.querySelector(".layout");
      layout.classList.toggle("is-comandos", panel === "comandos");
      layout.classList.toggle("is-agenda", panel === "agenda");
      layout.classList.toggle("is-clientes", panel === "clientes");
      layout.classList.toggle("is-dashboard", panel === "dashboard");
      if (panel === "dashboard") renderDashFromStore();
      if (panel === "clientes") renderClients();
    };
  });

  const btnNovoDesktop = $("btnNovoAgendamentoDesktop");
  if (btnNovoDesktop) btnNovoDesktop.addEventListener("click", beginAddCliente);

  const btnNovoMobile = $("btnNovoAgendamentoMobile");
  if (btnNovoMobile) btnNovoMobile.addEventListener("click", beginAddCliente);

  const headerHojeBtn = $("headerHojeBtn");
  if (headerHojeBtn) {
    headerHojeBtn.addEventListener("click", () => {
      cursor = startOfDay(now());
      render();
    });
  }
  const layoutEl = document.querySelector(".layout");
  if (!layoutEl.classList.contains("is-agenda") && !layoutEl.classList.contains("is-dashboard") && !layoutEl.classList.contains("is-comandos")) {
    layoutEl.classList.add("is-agenda");
  }

  document.querySelectorAll("#dashRange button").forEach((b) => {
    b.onclick = () => {
      dashRange = b.dataset.range;
      if (dashRange === "mes") dashMonth = null;
      document.querySelectorAll("#dashRange button").forEach((x) => x.classList.toggle("is-on", x === b));
      const custom = $("dashCustom");
      if (custom) custom.hidden = dashRange !== "periodo";
      if (dashRange === "periodo") {
        const { from, to } = dashBounds();
        if ($("dashFrom") && !$("dashFrom").value) $("dashFrom").value = from;
        if ($("dashTo") && !$("dashTo").value) $("dashTo").value = to;
      }
      renderDashFromStore();
    };
  });
  [["dashPrevMonth", -1], ["dashNextMonth", 1]].forEach(([id, delta]) => {
    const button = $(id);
    if (button) button.addEventListener("click", () => {
      const month = dashMonth || startOfDay(now());
      dashMonth = new Date(month.getFullYear(), month.getMonth() + delta, 1);
      renderDashFromStore();
    });
  });
  ["dashFrom", "dashTo"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener("change", () => renderDashFromStore());
  });
  const histClienteEl = $("histCliente");
  if (histClienteEl) {
    histClienteEl.addEventListener("change", () => {
      histCliente = histClienteEl.value;
      renderDashFromStore();
    });
  }
  const histPagoEl = $("histPago");
  if (histPagoEl) {
    histPagoEl.addEventListener("change", () => {
      histPago = histPagoEl.value;
      renderDashFromStore();
    });
  }
  const rateEl = $("valorHora");
  if (rateEl) {
    rateEl.value = String(settings.valorHora);
    rateEl.addEventListener("change", () => {
      const v = Number(rateEl.value);
      settings.valorHora = Number.isFinite(v) && v >= 0 ? v : DEFAULT_RATE;
      persistSettings();
      pushFinance();
      refreshEditTotal();
      renderDashFromStore();
    });
  }
  persistSettings();
  const payForm = $("payForm");
  if (payForm) {
    payForm.valor.addEventListener("input", refreshPayPreview);
    payForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const err = $("payErr");
      if (!payTarget) return;
      const valor = parseMoneyInput(payForm.valor.value);
      const data = payForm.data.value;
      const { from, to } = dashBounds();
      if (!(valor > 0)) {
        if (err) {
          err.hidden = false;
          err.textContent = "Informe um valor maior que zero.";
        }
        return;
      }
      if (!data || data < from || data > to) {
        if (err) {
          err.hidden = false;
          err.textContent = `Escolha uma data entre ${fmtIso(from)} e ${fmtIso(to)}.`;
        }
        return;
      }
      if (err) err.hidden = true;
      payments.push({
        id: uid(),
        cliente: payTarget.cliente,
        data,
        valor,
        createdAt: new Date().toISOString(),
      });
      persistPayments();
      payForm.valor.value = "";
      render();
    });
  }
  const payFill = $("payFill");
  if (payFill) {
    payFill.addEventListener("click", () => {
      if (!payTarget || !payForm) return;
      const pendente = round2((payTarget.total || 0) - (payTarget.pago || 0));
      const err = $("payErr");
      if (!(pendente > 0)) {
        if (err) {
          err.hidden = false;
          err.textContent = "Não há pendente neste período. Digite o adiantamento.";
        }
        return;
      }
      if (err) err.hidden = true;
      payForm.valor.value = String(pendente).replace(".", ",");
      refreshPayPreview();
      payForm.valor.focus();
    });
  }
  const payClose = $("payClose");
  if (payClose) {
    payClose.addEventListener("click", () => {
      const dlg = $("payDlg");
      if (dlg) dlg.close();
      payTarget = null;
    });
  }
  const discForm = $("discForm");
  if (discForm) {
    discForm.valor.addEventListener("input", refreshDiscPreview);
    discForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const err = $("discErr");
      if (!discTarget) return;
      const typed = parseMoneyInput(discForm.valor.value);
      const data = discForm.data.value;
      const { from, to } = dashBounds();
      const room = round2(Math.max(0, (discTarget.bruto || 0) - (discTarget.desconto || 0)));
      if (!(typed > 0)) {
        if (err) {
          err.hidden = false;
          err.textContent = "Informe um desconto maior que zero.";
        }
        return;
      }
      if (!(room > 0)) {
        if (err) {
          err.hidden = false;
          err.textContent = "Não há valor para descontar neste período.";
        }
        return;
      }
      if (!data || data < from || data > to) {
        if (err) {
          err.hidden = false;
          err.textContent = `Escolha uma data entre ${fmtIso(from)} e ${fmtIso(to)}.`;
        }
        return;
      }
      if (err) err.hidden = true;
      discounts.push({
        id: uid(),
        cliente: discTarget.cliente,
        data,
        valor: Math.min(typed, room),
        createdAt: new Date().toISOString(),
      });
      persistDiscounts();
      discForm.valor.value = "";
      render();
    });
  }
  const discFill = $("discFill");
  if (discFill) {
    discFill.addEventListener("click", () => {
      if (!discTarget || !discForm) return;
      const err = $("discErr");
      const room = round2(Math.max(0, (discTarget.bruto || 0) - (discTarget.desconto || 0)));
      const pendente = round2(discTarget.pendente || 0);
      const valor = Math.min(room, pendente);
      if (!(valor > 0)) {
        if (err) {
          err.hidden = false;
          err.textContent = "Não há pendente para descontar neste período.";
        }
        return;
      }
      if (err) err.hidden = true;
      discForm.valor.value = String(valor).replace(".", ",");
      refreshDiscPreview();
      discForm.valor.focus();
    });
  }
  const discClose = $("discClose");
  if (discClose) {
    discClose.addEventListener("click", () => {
      const dlg = $("discDlg");
      if (dlg) dlg.close();
      discTarget = null;
    });
  }
  const discList = $("discList");
  if (discList) {
    discList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-drop-disc]");
      if (!btn) return;
      discounts = discounts.filter((p) => p.id !== btn.dataset.dropDisc);
      persistDiscounts();
      render();
    });
  }
  const payList = $("payList");
  if (payList) {
    payList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-drop-pay]");
      if (!btn) return;
      payments = payments.filter((p) => p.id !== btn.dataset.dropPay);
      persistPayments();
      render();
    });
  }
  const pagoBtn = $("pagoBtn");
  if (pagoBtn) {
    pagoBtn.addEventListener("click", () => {
      setPagoBtn(!pagoEditing);
      refreshEditTotal();
    });
  }
  if (editForm.desconto) editForm.desconto.addEventListener("input", refreshEditTotal);
  if (editForm.descontoHora) editForm.descontoHora.addEventListener("input", refreshEditTotal);
  if (editForm.duracaoMin) editForm.duracaoMin.addEventListener("change", refreshEditTotal);

  cmd.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $("cmdForm").requestSubmit();
    }
  });

  say("ok", "Agenda do carro pronta. Segunda a sábado, 8:30–11:30 e 14:00–18:00. Domingo fechado. Manda o cliente e o horário, ou clica em Adicionar cliente.");

  async function pullFile() {
    try {
      const res = await fetch("data/agenda.json?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      const items = await res.json();
      if (Array.isArray(items) && items.length) await store.importAll(items, false);
    } catch (_) { /* arquivo opcional */ }
  }

  store.open().then(async (d) => {
    db = d;
    setSync("saving");
    render();
    const [cloudOk] = await Promise.all([store.pullCloud(), clientsStore.pull(), diegoStore.pull()]);
    if (syncPending === 0 && syncRetry.size === 0) {
      if (cloudOk) setSync("saved");
      else setSync("error");
    }
    if (!cloudOk) {
      await pullFile();
    }
    render();
  }).catch((err) => say("bad", "Banco local não abriu: " + err.message));

  window.addEventListener("online", () => {
    flushSync();
  });
  const syncBtn = $("syncState");
  if (syncBtn) syncBtn.addEventListener("click", () => {
    flushSync();
  });

  window.addEventListener("focus", async () => {
    await flushSync();
    const [a, c, d] = await Promise.all([store.pullCloud(), clientsStore.pull(), diegoStore.pull()]);
    if (a || c || d) render();
  });
  document.addEventListener("visibilitychange", async () => {
    if (!document.hidden) {
      await flushSync();
      const [a, c, d] = await Promise.all([store.pullCloud(), clientsStore.pull(), diegoStore.pull()]);
      if (a || c || d) render();
    }
  });
})();
