/* Estado de SR en el Siebel de ADP. SOLO LECTURA.
   Por cada SR hace lo mismo que a mano con la lupa: Search → Service Request → SR # → Search.
   La lupa te deja en "All Service Requests" con el SR cargado; el script lee de ahí
   Status, Sub-Status, Resolved On y Date Closed, sin entrar al ticket.
   No hace Query, New, Save ni edita nada (el Query de la lista no ve los Resolved/Closed).
   Un segundo clic en el favorito (o "Cerrar") lo detiene y lo cierra. */
(async function () {
  "use strict";
  const ID = "adpsr";
  const previo = document.getElementById(ID);
  if (previo) { window.__adpsrStop = true; previo.remove(); return; }
  if (!window.SiebelApp || !SiebelApp.S_App) { alert("Esto se corre dentro del Siebel de ADP."); return; }
  window.__adpsrStop = false;

  const S = SiebelApp.S_App;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const RX = /1-\d{11}/g;
  const CAMPOS = { st: "Status", sub: "Sub-Status", res: "ESI SR Resolved Date", cl: "Closed Date", acc: "Account" };
  const CLAVE = "adpsr:ultimo";
  const esc = s => String(s == null ? "" : s).replace(/[<>&"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
  const txt = e => ((e && (e.innerText || e.textContent)) || "").replace(/\s+/g, " ").trim();
  const vis = e => { if (!e || !e.getBoundingClientRect) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };

  /* ---------------- Siebel (solo lectura) ---------------- */
  const vista = () => { try { return S.GetActiveView(); } catch (e) { return null; } };
  const nombreVista = () => { const v = vista(); try { return v ? v.GetName() : ""; } catch (e) { return ""; } };
  const applets = () => { try { return Object.values(vista().GetAppletMap() || {}); } catch (e) { return []; } };
  const bcDe = a => { try { return a.GetBusComp(); } catch (e) { return null; } };
  const esSR = a => { const bc = bcDe(a); try { return !!bc && bc.GetName() === "Service Request"; } catch (e) { return false; } };
  const enQuery = a => { try { return !!a.GetPModel().Get("IsInQueryMode"); } catch (e) { return false; } };
  const filas = a => { try { return a.GetPModel().Get("GetRecordSet") || []; } catch (e) { return []; } };

  function sucio() {
    for (const a of applets()) {
      if (enQuery(a)) return "un applet está en modo Query (apretá Cancel)";
      const bc = bcDe(a);
      try { if (bc && typeof bc.IsCommitPending === "function" && bc.IsCommitPending()) return "hay un registro con cambios sin guardar"; } catch (e) {}
    }
    return "";
  }

  function errorSiebel() {
    const d = [...document.querySelectorAll(".ui-dialog,[role=alertdialog],[role=dialog]")]
      .filter(e => vis(e) && /SBL-[A-Z]{3}-\d+/.test(txt(e)));
    return d.length ? txt(d[0]).slice(0, 220) : "";
  }

  function ocupado() {
    try { if (S.uiStatus && typeof S.uiStatus.IsBusy === "function" && S.uiStatus.IsBusy()) return true; } catch (e) {}
    if (document.querySelector("[aria-busy=true]")) return true;
    return [...document.querySelectorAll(".siebui-busy,.siebui-mask-overlay,.siebui-spinner")].some(vis);
  }

  function leer(sr) {
    let f = null;
    for (const a of applets()) {
      if (!esSR(a)) continue;
      const r = filas(a).find(x => x && x["SR Number"] === sr);
      if (!r) continue;
      f = f || {};
      for (const k in CAMPOS) if (f[k] == null && r[CAMPOS[k]] != null) f[k] = r[CAMPOS[k]];
    }
    return f && f.st != null ? f : null;
  }

  async function esperar(cond, ms, paso = 200) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (window.__adpsrStop) throw new Error("detenido");
      const e = errorSiebel(); if (e) throw new Error(e);
      const r = cond(); if (r) return r;
      await sleep(paso);
    }
    return null;
  }

  /* ---------------- lupa (nombres sacados del Siebel de ADP) ---------------- */
  const campoSR = () => [...document.querySelectorAll('input.msfv[title="SR #"]')].find(vis) || null;
  const dialogo = () => { const i = campoSR(); return i ? (i.closest(".ui-dialog") || i.closest("form") || i.parentElement.parentElement.parentElement) : null; };

  async function abrirLupa() {
    if (campoSR()) return;
    const b = document.getElementById("adp-recent-records-button");
    if (b) b.click();
    if (await esperar(() => campoSR(), 8000)) return;
    avisar("Abrí la lupa (Search → Service Request) y sigo solo…", "warn");
    if (!await esperar(() => campoSR(), 60000, 300)) throw new Error("no se abrió la lupa");
    avisar("");
  }

  function escribir(i, v) {
    i.focus();
    if (window.jQuery) jQuery(i).val(v);
    else Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, v);
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
    i.dispatchEvent(new Event("input", { bubbles: true }));
    i.dispatchEvent(new KeyboardEvent("keyup", { key: "1", bubbles: true }));
    if (window.jQuery) jQuery(i).trigger("change");
    else i.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function consultar(sr) {
    await abrirLupa();
    const dlg = dialogo();
    // "Search In" en Service Request (es el buscador, no un dato).
    const ent = dlg && dlg.querySelector("select.entity");
    if (ent && !/service request/i.test((ent.options[ent.selectedIndex] || {}).text || "")) {
      const o = [...ent.options].find(x => /^\s*service requests?\s*$/i.test(x.text));
      if (!o) throw new Error('en la lupa no está la opción "Service Request"');
      ent.selectedIndex = o.index;
      if (window.jQuery) jQuery(ent).trigger("change"); else ent.dispatchEvent(new Event("change", { bubbles: true }));
      await sleep(600);
    }
    // Vaciar los otros criterios de la lupa y poner el SR.
    if (dlg) dlg.querySelectorAll("input.msfv").forEach(i => { if (i.title !== "SR #" && i.value) escribir(i, ""); });
    const inp = campoSR();
    if (!inp) throw new Error("no encuentro el campo SR # de la lupa");
    escribir(inp, sr);
    await sleep(200);
    const btn = (dialogo() || document).querySelector("button.btngsearch");
    if (!btn) throw new Error("no encuentro el botón Search de la lupa");
    btn.click();

    // Esperar a que Siebel muestre ese SR (en la lista + detalle) o confirme que no hay nada.
    let quietoDesde = 0;
    const t0 = Date.now();
    const r = await esperar(() => {
      const f = leer(sr); if (f) return f;
      if (Date.now() - t0 < 2500 || ocupado()) { quietoDesde = 0; return null; }
      const d = dialogo();
      if (d && /no (records|results|data)|not found|sin resultados/i.test(txt(d))) return { vacio: true };
      // Sin pista explícita: si la pantalla quedó quieta sin ese SR un buen rato, no existe.
      quietoDesde = quietoDesde || Date.now();
      if (Date.now() - quietoDesde > 6000) return { vacio: true };
      return null;
    }, 40000);
    if (r && r.vacio) return { sr, st: "NO ENCONTRADO" };
    if (r) return Object.assign({ sr }, r);
    throw new Error("sin respuesta");
  }

  /* 11/25/2026 01:57:28 PM (formato de la sesión, EE.UU.) → 25/11/2026 */
  const fecha = v => {
    const m = String(v || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? `${m[2].padStart(2, "0")}/${m[1].padStart(2, "0")}/${m[3]}` : String(v || "");
  };

  /* ---------------- interfaz ---------------- */
  const host = document.createElement("div");
  host.id = ID;
  host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483000";
  // Que las teclas, el foco y el pegado del panel no los agarre Siebel.
  ["keydown", "keyup", "keypress", "focusin", "focusout", "paste", "copy", "cut", "input",
   "mousedown", "mouseup", "click", "pointerdown", "pointerup"]
    .forEach(ev => host.addEventListener(ev, e => e.stopPropagation()));
  const R = host.attachShadow({ mode: "open" });
  document.body.append(host);
  R.innerHTML = `<style>
    *{box-sizing:border-box;margin:0;padding:0}
    .c{width:540px;max-height:78vh;display:flex;flex-direction:column;background:#FBFAF5;color:#1C2621;
       border:1px solid #1C2621;border-radius:3px;box-shadow:0 14px 40px rgba(28,38,33,.3);
       font:400 13.5px/1.45 Segoe UI,system-ui,sans-serif}
    .h{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid #CBD5C7}
    .h b{font-size:14.5px;font-weight:600}.h span{margin-left:auto;color:#6C776F;font-size:12px}
    .b{padding:12px 14px;overflow:auto}
    textarea{width:100%;height:90px;font:12.5px Consolas,monospace;border:1px solid #CBD5C7;border-radius:2px;padding:6px}
    .fila{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}
    button{font:inherit;font-size:13px;padding:6px 12px;border-radius:2px;cursor:pointer;border:1px solid #CBD5C7;background:#fff;color:#1C2621}
    button.p{background:#2F6B4F;border-color:#2F6B4F;color:#fff;font-weight:500}
    button[disabled]{opacity:.5;cursor:default}
    .est{color:#6C776F;font-size:12.5px;margin-top:8px;min-height:18px}
    .warn{color:#8A4B0F;font-weight:600}
    table{border-collapse:collapse;width:100%;margin-top:10px;font-size:12.5px}
    th,td{border-bottom:1px solid #E1E6DE;padding:4px 6px;text-align:left;white-space:nowrap}
    th{font-weight:600;background:#E4EDE3;position:sticky;top:0}
    td.sr{font-family:Consolas,monospace}
    tr.ok td{background:#EAF4EC}tr.mal td{background:#FBEDE6}
  </style>
  <div class="c">
    <div class="h"><b>Estado de SR · ADP</b><span>solo lectura</span></div>
    <div class="b">
      <textarea placeholder="Pegá acá los SR (la columna N° ADP del Excel, uno por línea)"></textarea>
      <div class="fila">
        <button data-a="pegar">Pegar</button>
        <button class="p" data-a="ir">Consultar</button>
        <button data-a="parar" disabled>Detener</button>
        <button data-a="copiar" disabled>Copiar para Excel</button>
        <button data-a="diag">Diagnóstico</button>
        <button data-a="cerrar" style="margin-left:auto">Cerrar</button>
      </div>
      <div class="est"></div>
      <div class="tab"></div>
    </div>
  </div>`;
  const $ = s => R.querySelector(s);
  const avisar = (m, cls) => { const e = $(".est"); e.textContent = m; e.className = "est" + (cls ? " " + cls : ""); };

  let res = [];
  try { const g = JSON.parse(localStorage.getItem(CLAVE) || "null"); if (g) { $("textarea").value = g.srs.join("\n"); res = g.res; } } catch (e) {}

  const CERRADO = /^(resolved|closed|cancel)/i;
  function pintar() {
    if (!res.length) { $(".tab").innerHTML = ""; $('[data-a="copiar"]').disabled = true; return; }
    $(".tab").innerHTML = `<table><tr><th>SR</th><th>Status</th><th>Sub-Status</th><th>Resolved On</th><th>Date Closed</th><th>Cuenta</th></tr>` +
      res.map(r => `<tr class="${CERRADO.test(r.st || "") ? "ok" : /^(NO |ERROR)/.test(r.st || "") ? "mal" : ""}">
        <td class="sr">${esc(r.sr)}</td><td>${esc(r.st)}</td><td>${esc(r.sub)}</td>
        <td title="${esc(r.res)}">${esc(fecha(r.res))}</td><td title="${esc(r.cl)}">${esc(fecha(r.cl))}</td><td>${esc(r.acc)}</td></tr>`).join("") +
      `</table>`;
    $('[data-a="copiar"]').disabled = false;
  }
  pintar();

  async function alPortapapeles(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch (e) {
      const a = document.createElement("textarea"); a.value = t; document.body.append(a); a.select();
      const ok = document.execCommand("copy"); a.remove(); return ok;
    }
  }
  const tsv = () => [["SR", "Status", "Sub-Status", "Resolved On", "Date Closed", "Cuenta"],
    ...res.map(r => [r.sr, r.st, r.sub, fecha(r.res), fecha(r.cl), r.acc])]
    .map(f => f.map(v => String(v == null ? "" : v).replace(/[\t\n\r]/g, " ")).join("\t")).join("\n");

  $('[data-a="pegar"]').onclick = async () => {
    let t = "";
    try { t = await navigator.clipboard.readText(); } catch (e) {}
    if (!(t.match(RX) || []).length) t = prompt("Pegá los SR (Ctrl+V) y Aceptar:") || "";
    const n = [...new Set(t.match(RX) || [])];
    if (!n.length) { avisar("No encontré ningún SR en lo pegado.", "warn"); return; }
    $("textarea").value = n.join("\n");
    avisar(`${n.length} SR cargados. Tocá Consultar.`);
  };
  $('[data-a="copiar"]').onclick = async () => avisar(await alPortapapeles(tsv())
    ? "Copiado. Pegalo en Excel al lado de la lista (sale en el mismo orden)." : "No pude copiar.");
  $('[data-a="cerrar"]').onclick = () => { window.__adpsrStop = true; host.remove(); };
  $('[data-a="parar"]').onclick = () => { window.__adpsrStop = true; avisar("Deteniendo…"); };

  $('[data-a="ir"]').onclick = async () => {
    const srs = [...new Set($("textarea").value.match(RX) || [])];
    if (!srs.length) { avisar("No encontré ningún SR (formato 1- y 11 dígitos).", "warn"); return; }
    const s = sucio(); if (s) { avisar("No arranco: " + s + ".", "warn"); return; }
    window.__adpsrStop = false;
    $('[data-a="ir"]').disabled = true; $('[data-a="parar"]').disabled = false;
    res = srs.map(sr => ({ sr, st: "…" })); pintar();
    const t0 = Date.now();
    let corte = "";
    for (let n = 0; n < srs.length; n++) {
      if (window.__adpsrStop) break;
      avisar(`Buscando ${n + 1} de ${srs.length}: ${srs[n]}`);
      try { res[n] = await consultar(srs[n]); }
      catch (e) {
        if (e.message === "detenido") break;
        res[n] = { sr: srs[n], st: "ERROR", sub: e.message };
        if (!/sin respuesta/.test(e.message)) { corte = e.message; pintar(); break; }  // ante algo raro, se corta
      }
      pintar();
      try { localStorage.setItem(CLAVE, JSON.stringify({ srs, res })); } catch (e) {}
    }
    $('[data-a="ir"]').disabled = false; $('[data-a="parar"]').disabled = true;
    const cerr = res.filter(r => CERRADO.test(r.st || "")).length;
    const ok = await alPortapapeles(tsv());
    if (corte) avisar("Corté: " + corte + ". Tocá Diagnóstico y mandáselo a Claude.", "warn");
    else avisar(`Listo en ${Math.round((Date.now() - t0) / 1000)} s: ${res.length} SR, ${cerr} resueltos/cerrados.` + (ok ? " Ya está copiado para Excel." : ""));
  };

  /* ---------------- diagnóstico (para mandarle a Claude si algo falla) ---------------- */
  $('[data-a="diag"]').onclick = async () => {
    const d = dialogo();
    const info = {
      vista: nombreVista(),
      applets: applets().map(a => ({ applet: a.GetName(), bc: (bcDe(a) || { GetName: () => "" }).GetName(), query: enQuery(a),
        filas: filas(a).length, sr: filas(a).slice(0, 3).map(r => r["SR Number"]), claves: filas(a)[0] ? Object.keys(filas(a)[0]).length : 0 })),
      lupaAbierta: !!campoSR(),
      botonLupa: !!document.getElementById("adp-recent-records-button"),
      lupa: d ? { cls: String(d.className).slice(0, 80), texto: txt(d).slice(0, 800),
        entidad: ((d.querySelector("select.entity") || {}).value || ""), buscar: !!d.querySelector("button.btngsearch") } : null,
      ocupado: ocupado(), error: errorSiebel(), ultimo: res.slice(-3)
    };
    avisar(await alPortapapeles(JSON.stringify(info, null, 1)) ? "Diagnóstico copiado. Pegáselo a Claude." : "No pude copiar el diagnóstico.");
  };
})();
