/* Kayıt Haftası Rezervasyon Sunucusu — arayüz
 *
 * Bu dosyada zamanlama ya da rezervasyon kuralı YOKTUR. Tüm hesaplar sunucuda
 * (sunucu/simulasyon.py, sunucu/canli.py) yapılır; burada yalnızca sunucunun
 * döndürdüğü parçalar, olay anı görüntüleri ve sonuçlar çizilir.
 */
"use strict";

const $ = (s, k = document) => k.querySelector(s);
const $$ = (s, k = document) => [...k.querySelectorAll(s)];
const PARAMLAR = ["isci_sayisi", "kuantum_ms", "baglam_ms", "yaslanma_ms"];
const POLITIKALAR = ["FCFS", "SJF", "ONCELIK", "RR"];
const POLITIKA_AD = { FCFS: "FCFS", SJF: "SJF", ONCELIK: "ÖNCELİK", RR: "RR" };
const ETIKET_G = 74;   // çizelgede işçi adı sütununun genişliği (px)
const SAG_BOSLUK = 28;

const S = {
  senaryolar: [],
  baslangic: null, baslangicAd: "", taleplerMetin: "", taleplerAd: "",
  dosyaParam: {}, param: {}, dosyalar: {},
  sekme: "sim",
  sim: null, kars: null,
  t: 0, px: 1, sigdir: true, secili: null,
  sirala: { alan: "no", yon: 1 }, filtre: "hepsi",
  tekrar: 5, canliGecmis: [], canliCalisiyor: false, sonGunluk: null,
  istekNo: 0,
};

/* ------------------------------------------------------------------ yardımcılar */

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const sayi = (n) => Number(n).toLocaleString("tr-TR");

function talepRengi(no) {
  const h = (no * 137.508) % 360;
  return { dolgu: `hsl(${h} 72% 87%)`, kenar: `hsl(${h} 42% 58%)`, metin: `hsl(${h} 55% 24%)` };
}
function kullaniciRengi(id) {
  const liste = S.sim?.kullanicilar ?? [];
  const i = Math.max(0, liste.findIndex((u) => u.id === id));
  const h = (i * 137.508 + 200) % 360;
  return { dolgu: `hsl(${h} 70% 92%)`, kenar: `hsl(${h} 45% 62%)`, metin: `hsl(${h} 55% 26%)` };
}

async function api(yol, govde) {
  const ayar = govde === undefined ? {} :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) };
  const yanit = await fetch(yol, ayar);
  const veri = await yanit.json().catch(() => ({ hata: yanit.statusText }));
  if (!yanit.ok) throw new Error(veri.hata || "İstek başarısız");
  return veri;
}

function girdi() {
  const b = { ...S.baslangic, politika: S.param.politika };
  for (const p of PARAMLAR) b[p] = S.param[p];
  return { baslangic: b, talepler: S.taleplerMetin };
}

function geriBildirim(metin, tur = "") {
  const k = $("#geri-bildirim");
  k.textContent = metin;
  k.className = "geri-bildirim " + tur;
}

function indir(ad, metin) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([metin], { type: "application/x-ndjson" }));
  a.download = ad;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function rozet(durum, kod) {
  if (!durum) return "";
  return durum === "TAMAM"
    ? `<span class="rozet tamam">TAMAM</span>`
    : `<span class="rozet red">RED</span><span class="kod">${esc(kod)}</span>`;
}

/* ------------------------------------------------------------------ girdi ve parametreler */

async function senaryolariYukle() {
  try {
    S.senaryolar = await api("/api/senaryolar");
  } catch (e) {
    geriBildirim("Senaryolar yüklenemedi: " + e.message, "kotu");
    return;
  }
  const sec = $("#senaryo");
  sec.innerHTML = `<option value="">— Kendi dosyalarım —</option>` +
    S.senaryolar.map((s, i) => `<option value="${i}">${esc(s.ad)}</option>`).join("");
  if (S.senaryolar.length) {
    sec.value = "0";
    senaryoSec(0);
  }
}

async function senaryoSec(i) {
  // Diskteki dosya değişmiş olabilir: her seçimde sunucudan yeniden oku
  try { S.senaryolar = await api("/api/senaryolar"); } catch { /* önbellektekiyle devam */ }
  const s = S.senaryolar[i];
  if (!s) return;
  S.dosyalar = {};
  S.baslangic = s.baslangic;
  S.baslangicAd = "baslangic.json";
  S.taleplerMetin = s.talepler;
  S.taleplerAd = "talepler.jsonl";
  yeniGirdi();
}

function yeniGirdi() {
  S.dosyaParam = { politika: S.baslangic?.politika };
  for (const p of PARAMLAR) S.dosyaParam[p] = S.baslangic?.[p];
  S.param = { ...S.dosyaParam };
  S.t = 0; S.sigdir = true; S.secili = null;
  S.canliGecmis = []; S.sonGunluk = null;
  $("#ad-baslangic").textContent = S.baslangicAd || "—";
  $("#ad-talepler").textContent = S.taleplerAd || "—";
  $("#ad-baslangic").title = S.baslangicAd;
  $("#ad-talepler").title = S.taleplerAd;
  paramlariGoster();
  gecmisCiz(); gunlukCiz(); canliIlerlemeSifirla();
  simCalistir();
}

async function dosyaOku(dosya, tur) {
  const metin = await dosya.text();
  S.dosyalar[tur] = { dosya, metin };
  if (tur === "baslangic") {
    try {
      S.baslangic = JSON.parse(metin.replace(/^﻿/, ""));
    } catch (e) {
      geriBildirim(`${dosya.name}: geçerli bir JSON değil`, "kotu");
      return false;
    }
    S.baslangicAd = dosya.name;
  } else {
    S.taleplerMetin = metin;
    S.taleplerAd = dosya.name;
  }
  $("#senaryo").value = "";
  return true;
}

function paramlariGoster() {
  $$("#politika button").forEach((b) => b.classList.toggle("secili", b.dataset.deger === S.param.politika));
  let degisti = S.param.politika !== S.dosyaParam.politika;
  for (const k of $$(".param")) {
    const ad = k.dataset.ad;
    const inp = $("input", k);
    if (document.activeElement !== inp) inp.value = S.param[ad] ?? "";
    const fark = S.param[ad] !== S.dosyaParam[ad];
    degisti ||= fark;
    k.classList.toggle("degisti", fark);
    k.title = fark ? `Dosyadaki değer: ${S.dosyaParam[ad]}` : "";
    const ilgili = k.dataset.politika;
    k.classList.toggle("pasif", !!ilgili && ilgili !== S.param.politika);
  }
  $("#param-sifirla").hidden = !degisti;
}

let calistirZamanlayici = null;
function paramDegisti() {
  paramlariGoster();
  clearTimeout(calistirZamanlayici);
  calistirZamanlayici = setTimeout(() => simCalistir(), 160);
}

/* ------------------------------------------------------------------ çalıştırma */

/* Çalıştırmadan önce dosyaları yeniden okur. Başlangıç dosyası diskte
 * değiştirildiyse yeni değerler kod değişikliği olmadan kullanılır. */
async function girdiyiTazele() {
  const sec = $("#senaryo").value;
  if (sec !== "") {
    try {
      const liste = await api("/api/senaryolar");
      const s = liste[+sec];
      if (s && (JSON.stringify(s.baslangic) !== JSON.stringify(S.baslangic) || s.talepler !== S.taleplerMetin)) {
        S.senaryolar = liste;
        await senaryoSec(+sec);
        geriBildirim("Dosya diskte değişmiş, yeniden okundu.", "iyi");
        return true;
      }
    } catch { /* sunucuya ulaşılamazsa eldekiyle devam */ }
    return false;
  }
  let degisti = false;
  for (const [tur, k] of Object.entries(S.dosyalar)) {
    try {
      const yeni = await k.dosya.text();
      if (yeni !== k.metin && await dosyaOku(k.dosya, tur)) degisti = true;
    } catch { /* tarayıcı değişen dosyayı okumaya izin vermezse yeniden seçilmeli */ }
  }
  if (degisti) yeniGirdi();
  return degisti;
}

/* Sol paneldeki ana düğme: açık sekmeye göre davranır. */
async function calistir() {
  const degisti = await girdiyiTazele();
  if (S.sekme === "canli") return canliBaslat();
  if (!degisti) return simCalistir();
}

/* Simülasyonu ve dört politikalı karşılaştırmayı sunucuda çalıştırır. */
async function simCalistir() {
  if (!S.baslangic || !S.taleplerMetin) {
    geriBildirim("Önce başlangıç ve talep dosyasını seçin.", "kotu");
    return;
  }
  const no = ++S.istekNo;
  const t0 = performance.now();
  geriBildirim("Çalıştırılıyor…");
  try {
    const [sim, kars] = await Promise.all([api("/api/simule", girdi()), api("/api/karsilastir", girdi())]);
    if (no !== S.istekNo) return;          // daha yeni bir istek var
    S.sim = sim; S.kars = kars;
    if (S.secili && !sim.talepler.some((t) => t.no === S.secili)) S.secili = null;
    S.t = Math.min(S.t, sim.ozet.toplam_sure_ms);
    simCiz();
    karsCiz();
    const ms = Math.round(performance.now() - t0);
    geriBildirim(`✓ ${sim.talepler.length} talep · ${POLITIKA_AD[sim.parametreler.politika]} · ${sim.parametreler.isci_sayisi} işçi · ${ms} ms`, "iyi");
    $("#girdi-ozet").textContent =
      `${sim.talepler.length} talep · ${sim.kaynaklar.length} kaynak · ${sim.kullanicilar.length} kullanıcı`;
  } catch (e) {
    if (no !== S.istekNo) return;
    geriBildirim(e.message, "kotu");
  }
}

/* ------------------------------------------------------------------ simülasyon sekmesi */

function simCiz() {
  kartlariCiz();
  cizelgeCiz();
  tabloCiz();
  zamanAyarla(S.t);
}

function kartlariCiz() {
  const o = S.sim.ozet;
  const kart = (ad, deger, birim = "", cls = "") =>
    `<div class="kart ${cls}"><span>${ad}</span><b>${sayi(deger)}${birim ? `<small>${birim}</small>` : ""}</b></div>`;
  $("#sim-kartlar").innerHTML =
    kart("Toplam süre", o.toplam_sure_ms, "ms") +
    kart("Toplam bekleme", o.toplam_bekleme_ms, "ms") +
    kart("En uzun bekleme", o.en_uzun_bekleme_ms, "ms") +
    kart("Bağlam değişimi", o.baglam_degisimi) +
    kart("Kabul (TAMAM)", o.tamam, "", "iyi") +
    kart("Red", o.red, "", o.red ? "kotu" : "");
}

const sonucHaritasi = () => new Map(S.sim.sonuclar.map((s) => [s.no, s]));
const talepHaritasi = () => new Map(S.sim.talepler.map((t) => [t.no, t]));

function toplamSure() { return Math.max(S.sim?.ozet.toplam_sure_ms ?? 0, 1); }

function sigdirPx() {
  const g = $("#cizelge-kaydir").clientWidth - ETIKET_G - SAG_BOSLUK;
  return Math.max(g / toplamSure(), 0.05);
}

function tikAdimi(px) {
  const adaylar = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000, 20000, 50000];
  return adaylar.find((a) => a * px >= 64) ?? 100000;
}

function cizelgeCiz() {
  const k = $("#cizelge");
  if (!S.sim) { k.innerHTML = ""; return; }
  if (S.sigdir) S.px = sigdirPx();
  const px = S.px, toplam = toplamSure();
  const genislik = ETIKET_G + toplam * px + SAG_BOSLUK;
  const sonuc = sonucHaritasi();
  const x = (t) => ETIKET_G + t * px;

  const adim = tikAdimi(px);
  let tikler = "", cizgiler = "";
  for (let t = 0; t <= toplam + adim / 2; t += adim) {
    tikler += `<div class="tik" style="left:${x(t)}px"><span>${t}</span></div>`;
    cizgiler += `<div class="izgara-cizgi" style="left:${x(t)}px"></div>`;
  }
  let html = `<div class="eksen" style="width:${genislik}px"><div class="satir-ad">ms</div><div class="cetvel">${tikler}</div></div>`;

  const isciSayisi = S.sim.parametreler.isci_sayisi;
  const satirlar = Array.from({ length: isciSayisi }, () => []);
  for (const p of S.sim.parcalar) satirlar[p.isci - 1].push(p);
  satirlar.forEach((parcalar, i) => {
    let ic = "";
    for (const p of parcalar) {
      if (p.baglam_bas != null && p.bas > p.baglam_bas) {
        ic += `<div class="baglam-kutu" style="left:${x(p.baglam_bas)}px;width:${(p.bas - p.baglam_bas) * px}px"></div>`;
      }
      const g = (p.bit - p.bas) * px;
      const r = talepRengi(p.talep);
      const s = sonuc.get(p.talep);
      const cls = ["parca"];
      if (!p.son) cls.push("devam");
      if (p.son && s?.durum === "RED") cls.push("red");
      if (g < 18) cls.push("dar");
      ic += `<div class="${cls.join(" ")}" data-no="${p.talep}" data-bas="${p.bas}" data-bit="${p.bit}"` +
        ` data-baglam="${p.baglam_bas ?? ""}" data-son="${p.son ? 1 : 0}"` +
        ` style="left:${x(p.bas)}px;width:${Math.max(g, 1)}px;background:${r.dolgu};border-color:${r.kenar};color:${r.metin}">` +
        `${g >= 18 ? p.talep : ""}</div>`;
    }
    html += `<div class="satir" style="width:${genislik}px"><div class="satir-ad">İşçi ${i + 1}</div>${ic}</div>`;
  });
  html += cizgiler + `<div class="imlec" id="imlec"></div>`;
  k.innerHTML = html;
  k.style.width = genislik + "px";
  vurgula(S.secili);
}

function vurgula(no) {
  const k = $("#cizelge");
  k.classList.toggle("vurgulu", no != null);
  $$(".parca", k).forEach((p) => p.classList.toggle("vurgu", no != null && +p.dataset.no === no));
}

function imleciGuncelle() {
  const im = $("#imlec");
  if (im) im.style.left = ETIKET_G + S.t * S.px + "px";
}

function goruneAl(t) {
  const kd = $("#cizelge-kaydir");
  const xx = ETIKET_G + t * S.px;
  if (xx < kd.scrollLeft + ETIKET_G + 20 || xx > kd.scrollLeft + kd.clientWidth - 30) {
    kd.scrollLeft = Math.max(0, xx - kd.clientWidth / 2);
  }
}

function yakinlastir(carpan, merkezX) {
  if (!S.sim) return;
  const kd = $("#cizelge-kaydir");
  const ekranX = merkezX ?? kd.clientWidth / 2;
  const tMerkez = (kd.scrollLeft + ekranX - ETIKET_G) / S.px;
  S.px = Math.min(Math.max(S.px * carpan, sigdirPx() * 0.999), 40);
  S.sigdir = false;
  cizelgeCiz();
  imleciGuncelle();
  kd.scrollLeft = Math.max(0, ETIKET_G + tMerkez * S.px - ekranX);
}

/* --- zamanda gezinme --- */

function anIndeksi(t) {
  const anlar = S.sim?.anlar ?? [];
  let lo = 0, hi = anlar.length - 1, sonuc = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (anlar[m].t <= t) { sonuc = m; lo = m + 1; } else hi = m - 1;
  }
  return sonuc;
}

function zamanAyarla(t, kaydir = false) {
  if (!S.sim) return;
  S.t = Math.max(0, Math.min(Math.round(t), toplamSure()));
  const kay = $("#an-kaydirici");
  kay.max = toplamSure();
  kay.value = S.t;
  $("#an-t").textContent = sayi(S.t);
  const i = anIndeksi(S.t);
  const anlar = S.sim.anlar;
  $("#an-sira").textContent = anlar.length
    ? (i >= 0 && anlar[i].t === S.t ? `· olay anı ${i + 1}/${anlar.length}` : `· olay anları arasında`)
    : "";
  imleciGuncelle();
  if (kaydir) goruneAl(S.t);
  anPaneliCiz();
}

function olayaGit(yon) {
  const anlar = S.sim?.anlar ?? [];
  if (!anlar.length) return;
  let hedef;
  if (yon > 0) hedef = anlar.find((a) => a.t > S.t)?.t ?? anlar[anlar.length - 1].t;
  else hedef = [...anlar].reverse().find((a) => a.t < S.t)?.t ?? 0;
  zamanAyarla(hedef, true);
}

function anPaneliCiz() {
  const k = $("#an-icerik");
  const sim = S.sim;
  $("#an-baslik").textContent = `t = ${sayi(S.t)} ms anındaki durum`;
  const i = anIndeksi(S.t);
  const an = i >= 0 ? sim.anlar[i] : null;
  const talepler = talepHaritasi();
  const politika = sim.parametreler.politika;

  // Hazır kuyruk
  const kuyruk = an?.kuyruk ?? [];
  let html = `<h4>Hazır kuyruk <span class="soluk">· ${politika === "RR" ? "kuyruk sırası" : "seçilme sırası"}</span></h4>`;
  if (!kuyruk.length) html += `<div class="soluk">Kuyruk boş</div>`;
  else {
    html += `<div class="kuyruk">` + kuyruk.map((q) => {
      const r = talepRengi(q.no);
      const ek = q.etkin_oncelik != null ? ` · öncelik ${q.etkin_oncelik}` : "";
      return `<span class="oge" data-no="${q.no}" style="background:${r.dolgu};border-color:${r.kenar};color:${r.metin}"` +
        ` title="Talep ${q.no} · kalan iş ${q.kalan_ms} ms${ek}">#${q.no} <small>${q.kalan_ms} ms${ek}</small></span>`;
    }).join(`<span class="ok">›</span>`) + `</div>`;
  }

  // İşçiler
  html += `<h4>İşçiler</h4><div class="isci-durum">`;
  for (let w = 1; w <= sim.parametreler.isci_sayisi; w++) {
    const d = an?.isciler[w - 1];
    let metin = `<span class="soluk">Boşta</span>`;
    if (d && d.talep != null) {
      const r = talepRengi(d.talep);
      const etiket = `<span class="oge-mini" style="font-weight:700;color:${r.metin}">#${d.talep}</span>`;
      metin = S.t < d.calisma_bas
        ? `${etiket} için bağlam değişimi <span class="soluk">(${d.calisma_bas} ms'ye kadar)</span>`
        : `${etiket} çalışıyor <span class="soluk">(parça ${d.calisma_bas}–${d.bitis} ms)</span>`;
    }
    html += `<span class="ad">İşçi ${w}</span><span>${metin}</span>`;
  }
  html += `</div>`;

  // Slot sahipleri
  const sahip = new Map((an?.sahipler ?? []).map(([kaynak, slot, u]) => [`${kaynak}#${slot}`, u]));
  html += `<h4>Slot sahipleri</h4>`;
  for (const kay of sim.kaynaklar) {
    html += `<div class="slot-kaynak"><div class="kaynak-ad">${esc(kay.id)}</div><div class="slotlar">`;
    for (let s = 1; s <= kay.slot_sayisi; s++) {
      const u = sahip.get(`${kay.id}#${s}`);
      if (u) {
        const r = kullaniciRengi(u);
        html += `<div class="slot dolu" style="background:${r.dolgu};border-color:${r.kenar};color:${r.metin}">#${s}<b>${esc(u)}</b></div>`;
      } else html += `<div class="slot">#${s}<b class="soluk">boş</b></div>`;
    }
    html += `</div></div>`;
  }

  // Bu anın olayları
  html += `<h4>Olaylar</h4>`;
  if (an && an.t === S.t) {
    html += `<ul class="olaylar">${an.olaylar.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`;
  } else if (an) {
    html += `<div class="soluk">Bu anda olay yok. Durum en son olay anına (${an.t} ms) aittir.</div>`;
  } else {
    html += `<div class="soluk">Henüz hiçbir talep gelmedi.</div>`;
  }
  k.innerHTML = html;
  void talepler;
}

/* --- talep tablosu --- */

function tabloSatirlari() {
  const sonuc = sonucHaritasi();
  return S.sim.talepler.map((t) => {
    const s = sonuc.get(t.no) ?? {};
    return { ...t, ...s, sonuc: (s.durum ?? "") + (s.kod ?? "") };
  });
}

function tabloCiz() {
  const { alan, yon } = S.sirala;
  let satirlar = tabloSatirlari();
  if (S.filtre !== "hepsi") satirlar = satirlar.filter((s) => s.durum === S.filtre);
  satirlar.sort((a, b) => {
    const x = a[alan], y = b[alan];
    const fark = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), "tr");
    return fark * yon || (a.no - b.no);
  });
  $$("#talep-tablosu th").forEach((th) => {
    th.classList.toggle("sirali", th.dataset.alan === alan);
    th.classList.toggle("azalan", th.dataset.alan === alan && yon < 0);
  });
  const turAd = { rezervasyon: "Rezervasyon", paket: "Paket", iptal: "İptal" };
  $("#talep-tablosu tbody").innerHTML = satirlar.map((s) => {
    const r = talepRengi(s.no);
    return `<tr data-no="${s.no}" class="${s.no === S.secili ? "secili" : ""}">
      <td class="sayi"><span class="no-hucre"><i class="renk-nokta" style="background:${r.dolgu};border-color:${r.kenar}"></i>${s.no}</span></td>
      <td class="sayi">${s.varis_ms}</td><td class="sayi">${s.islem_ms}</td>
      <td>${esc(turAd[s.tur] ?? s.tur)}</td><td>${esc(s.kullanici)}</td>
      <td class="istek" title="${esc(s.istek)}">${esc(s.istek)}</td>
      <td class="sayi">${s.baslama_ms}</td><td class="sayi">${s.bitis_ms}</td>
      <td class="sayi">${s.bekleme_ms}</td><td class="sayi">${s.isci}</td>
      <td>${rozet(s.durum, s.kod)}</td></tr>`;
  }).join("") || `<tr><td colspan="11" class="soluk" style="text-align:center;padding:18px">Gösterilecek talep yok</td></tr>`;
}

function talepSec(no, zamanaGit = true) {
  S.secili = S.secili === no ? null : no;
  vurgula(S.secili);
  $$("#talep-tablosu tbody tr").forEach((tr) => tr.classList.toggle("secili", +tr.dataset.no === S.secili));
  if (S.secili != null) {
    const tr = $(`#talep-tablosu tbody tr[data-no="${no}"]`);
    tr?.scrollIntoView({ block: "nearest" });
    if (zamanaGit) {
      const s = sonucHaritasi().get(no);
      if (s) zamanAyarla(s.bitis_ms, true);   // sonuçlanma anına git
    }
  }
}

/* --- ipucu balonu --- */

function balonGoster(e, html) {
  const b = $("#balon");
  b.innerHTML = html;
  b.hidden = false;
  const g = b.offsetWidth, y = b.offsetHeight;
  let x = e.clientX + 14, yy = e.clientY + 14;
  if (x + g > innerWidth - 8) x = e.clientX - g - 14;
  if (yy + y > innerHeight - 8) yy = e.clientY - y - 14;
  b.style.left = x + "px";
  b.style.top = yy + "px";
}
const balonGizle = () => { $("#balon").hidden = true; };

function parcaBalonu(el) {
  const no = +el.dataset.no;
  const t = talepHaritasi().get(no);
  const s = sonucHaritasi().get(no);
  const baglam = el.dataset.baglam ? `<br><span class="soluk">Bağlam değişimi ${el.dataset.baglam}–${el.dataset.bas} ms</span>` : "";
  const son = el.dataset.son === "1"
    ? `Son parça · ${s.durum}${s.kod ? " " + s.kod : ""}`
    : "Kuantum doldu, kuyruğa döndü";
  return `<b>Talep ${no}</b> · ${esc(t.kullanici)} · ${esc(t.tur)}<br>` +
    `<span class="soluk">${esc(t.istek)}</span><br>` +
    `Parça ${el.dataset.bas}–${el.dataset.bit} ms${baglam}<br>${son}` +
    `<br><span class="soluk">Varış ${t.varis_ms} · işlem ${t.islem_ms} · bekleme ${s.bekleme_ms} ms</span>`;
}

/* ------------------------------------------------------------------ karşılaştırma sekmesi */

function karsCiz() {
  const k = S.kars;
  if (!k) return;
  const aktif = S.sim?.parametreler.politika;
  const olculer = [
    ["toplam_sure_ms", "Toplam süre (ms)", -1],
    ["toplam_bekleme_ms", "Toplam bekleme (ms)", -1],
    ["en_uzun_bekleme_ms", "En uzun bekleme (ms)", -1],
    ["baglam_degisimi", "Bağlam değişimi", -1],
    ["tamam", "Kabul (TAMAM)", 1],
    ["red", "Red", -1],
  ];
  let html = `<thead><tr><th>Ölçü</th>` + POLITIKALAR.map((p) =>
    `<th class="sayi ${p === aktif ? "aktif-politika" : ""}"><div class="politika-bas">${POLITIKA_AD[p]}` +
    `<button class="baglanti" data-ac="${p}">${p === aktif ? "seçili politika" : "çizelgede aç →"}</button></div></th>`).join("") +
    `</tr></thead><tbody>`;
  for (const [alan, ad, yon] of olculer) {
    const degerler = POLITIKALAR.map((p) => k.politikalar[p].ozet[alan]);
    const enIyi = yon < 0 ? Math.min(...degerler) : Math.max(...degerler);
    const hepsiAyni = degerler.every((d) => d === degerler[0]);
    const enBuyuk = Math.max(...degerler, 1);
    html += `<tr><td>${ad}</td>` + degerler.map((d) =>
      `<td class="sayi ${!hepsiAyni && d === enIyi ? "en-iyi" : ""}">${sayi(d)}` +
      `<div class="cubuk"><i style="width:${(d / enBuyuk) * 100}%"></i></div></td>`).join("") + `</tr>`;
  }
  $("#olcu-tablosu").innerHTML = html + `</tbody>`;
  karsTalepCiz();
}

function karsTalepCiz() {
  const k = S.kars;
  if (!k) return;
  const degisen = new Set(k.degisenler);
  const yalniz = $("#yalniz-degisen").checked;
  $("#degisen-sayisi").textContent = `${degisen.size} talebin sonucu politikaya göre değişiyor`;
  $("#degisen-sayisi").className = "rozet " + (degisen.size ? "uyari" : "");
  const talepler = yalniz ? k.talepler.filter((t) => degisen.has(t.no)) : k.talepler;
  let html = `<thead><tr><th class="sayi">No</th><th>Kullanıcı</th><th>Tür</th><th>İstek</th>` +
    POLITIKALAR.map((p) => `<th>${POLITIKA_AD[p]}</th>`).join("") + `</tr></thead><tbody>`;
  for (const t of talepler) {
    const sonuclar = POLITIKALAR.map((p) => k.politikalar[p].sonuclar[t.no - 1]);
    const anahtarlar = sonuclar.map((s) => s.durum + (s.kod ?? ""));
    const sayac = {};
    anahtarlar.forEach((a) => { sayac[a] = (sayac[a] ?? 0) + 1; });
    const cogunluk = Object.entries(sayac).sort((a, b) => b[1] - a[1])[0][0];
    html += `<tr class="${degisen.has(t.no) ? "degisen-satir" : ""}"><td class="sayi"><b>${t.no}</b></td>` +
      `<td>${esc(t.kullanici)}</td><td>${esc(t.tur)}</td><td class="istek">${esc(t.istek)}</td>` +
      sonuclar.map((s, i) => `<td class="${degisen.has(t.no) && anahtarlar[i] !== cogunluk ? "farkli" : ""}">` +
        `${rozet(s.durum, s.kod)} <span class="soluk">· ${s.bekleme_ms} ms</span></td>`).join("") + `</tr>`;
  }
  if (!talepler.length) html += `<tr><td colspan="8" class="soluk" style="text-align:center;padding:18px">Dört politikada da tüm taleplerin sonucu aynı.</td></tr>`;
  $("#kars-tablosu").innerHTML = html + `</tbody>`;
}

/* ------------------------------------------------------------------ canlı mod sekmesi */

function canliIlerlemeSifirla() {
  $("#canli-cubuk").style.width = "0";
  $("#canli-islenen").textContent = "0";
  $("#canli-toplam").textContent = S.sim?.talepler.length ?? "0";
  $("#canli-sure").textContent = "0";
  $("#canli-tur").textContent = "";
}

function canliButonlari(calisiyor) {
  $("#canli-baslat").disabled = calisiyor;
  $("#canli-baslat").textContent = calisiyor ? "Çalışıyor…" : "Canlı modu başlat";
  if (S.sekme === "canli") $("#calistir").disabled = calisiyor;
}

async function canliBaslat() {
  if (S.canliCalisiyor) return;
  if (!S.baslangic || !S.taleplerMetin) {
    geriBildirim("Önce başlangıç ve talep dosyasını seçin.", "kotu");
    return;
  }
  S.canliCalisiyor = true;
  canliButonlari(true);
  const n = S.tekrar;
  const istek = girdi();       // çalışma boyunca aynı girdi kullanılır
  try {
    for (let tur = 1; tur <= n; tur++) {
      $("#canli-tur").textContent = n > 1 ? `Çalıştırma ${tur} / ${n}` : "";
      geriBildirim(`Canlı mod çalışıyor (${tur}/${n})…`);
      const bas = await api("/api/canli", istek);
      $("#canli-toplam").textContent = bas.toplam;
      let d;
      for (;;) {
        d = await api("/api/canli/" + bas.is_id);
        $("#canli-islenen").textContent = d.islenen;
        $("#canli-sure").textContent = sayi(d.gecen_ms);
        $("#canli-cubuk").style.width = (100 * d.islenen / Math.max(d.toplam, 1)) + "%";
        if (d.bitti) break;
        await bekle(60);
      }
      if (d.hata) throw new Error(d.hata);
      S.canliGecmis.push({ sira: S.canliGecmis.length + 1, tamam: d.tamam, red: d.red, sure: d.gecen_ms,
        tutarli: d.dogrulama.tutarli, isci: bas.isci_sayisi });
      S.sonGunluk = d;
      gecmisCiz();
      gunlukCiz();
    }
    const son = S.sonGunluk;
    geriBildirim(`✓ Canlı mod bitti · ${son.tamam} kabul, ${son.red} red · günlük ${son.dogrulama.tutarli ? "tutarlı" : "TUTARSIZ"}`,
      son.dogrulama.tutarli ? "iyi" : "kotu");
  } catch (e) {
    geriBildirim("Canlı mod: " + e.message, "kotu");
  } finally {
    S.canliCalisiyor = false;
    canliButonlari(false);
  }
}

function gecmisCiz() {
  const g = S.canliGecmis;
  const ozet = $("#gecmis-ozet");
  if (!g.length) {
    ozet.innerHTML = `<div class="soluk">Henüz çalıştırma yok. Aynı dosyayı art arda çalıştırıp kabul sayısının değişip değişmediğini izleyin.</div>`;
    $("#gecmis-tablosu").innerHTML = "";
    return;
  }
  const kabuller = g.map((x) => x.tamam);
  const enAz = Math.min(...kabuller), enCok = Math.max(...kabuller);
  const enBuyuk = Math.max(...kabuller, 1);
  const tutarli = g.every((x) => x.tutarli);
  ozet.innerHTML =
    `<div class="gecmis-grafik" title="Her çubuk bir çalıştırmanın kabul sayısı">` +
    g.slice(-30).map((x) => `<div style="height:${(x.tamam / enBuyuk) * 100}%;background:${x.tutarli ? "" : "var(--red)"}"><span>${x.tamam}</span></div>`).join("") +
    `</div><div class="gecmis-metin">${g.length} çalıştırmada kabul sayısı ` +
    (enAz === enCok ? `hep <b>${enAz}</b> oldu.` : `<b>${enAz}–${enCok}</b> arasında değişti.`) +
    `<br>${tutarli ? "Tüm günlükler tutarlı ✓" : "<b style='color:var(--red)'>Tutarsız günlük var!</b>"}</div>`;
  $("#gecmis-tablosu").innerHTML =
    `<thead><tr><th class="sayi">#</th><th class="sayi">İşçi</th><th class="sayi">Kabul</th><th class="sayi">Red</th><th class="sayi">Süre (ms)</th><th>Günlük denetimi</th></tr></thead><tbody>` +
    [...g].reverse().map((x) => `<tr><td class="sayi">${x.sira}</td><td class="sayi">${x.isci}</td><td class="sayi"><b>${x.tamam}</b></td>` +
      `<td class="sayi">${x.red}</td><td class="sayi">${sayi(x.sure)}</td>` +
      `<td>${x.tutarli ? `<span class="rozet tamam">Tutarlı</span>` : `<span class="rozet red">Tutarsız</span>`}</td></tr>`).join("") +
    `</tbody>`;
}

function gunlukCiz() {
  const d = S.sonGunluk;
  $("#gunluk-indir").disabled = !d;
  if (!d) {
    $("#dogrulama-sonucu").innerHTML = "";
    $("#gunluk-tablosu").innerHTML = "";
    return;
  }
  const v = d.dogrulama;
  $("#dogrulama-sonucu").innerHTML = v.tutarli
    ? `<div class="dogrulama iyi">✓ Günlük tutarlı: sira alanına göre tek iş parçacığıyla yeniden işlendiğinde ${d.gunluk.length} satırın hepsi aynı durum ve kodu verdi, her talep tam bir kez var.</div>`
    : `<div class="dogrulama kotu">✕ Günlük tutarsız:<ul>${v.hatalar.slice(0, 8).map((h) => `<li>${esc(h)}</li>`).join("")}</ul></div>`;
  $("#gunluk-tablosu").innerHTML =
    `<thead><tr><th class="sayi">Sıra</th><th class="sayi">Talep</th><th class="sayi">İşçi</th><th>Durum</th></tr></thead><tbody>` +
    d.gunluk.map((g) => `<tr><td class="sayi">${g.sira}</td><td class="sayi"><b>${g.no}</b></td><td class="sayi">${g.isci}</td><td>${rozet(g.durum, g.kod)}</td></tr>`).join("") +
    `</tbody>`;
}

/* ------------------------------------------------------------------ olaylar */

function sekmeAc(ad) {
  S.sekme = ad;
  $$(".sekmeler button").forEach((b) => b.classList.toggle("aktif", b.dataset.sekme === ad));
  $$(".sekme-icerik").forEach((s) => s.classList.toggle("aktif", s.id === "sekme-" + ad));
  const etiket = { sim: "Simülasyonu çalıştır", kars: "Dört politikayı çalıştır", canli: "Canlı modu başlat" }[ad];
  $("#calistir").textContent = etiket;
  $("#calistir").disabled = ad === "canli" && S.canliCalisiyor;
  if (ad === "sim" && S.sim) { cizelgeCiz(); zamanAyarla(S.t); }
}

function olaylariBagla() {
  $$(".sekmeler button").forEach((b) => b.addEventListener("click", () => sekmeAc(b.dataset.sekme)));
  $("#calistir").addEventListener("click", () => calistir());

  $("#senaryo").addEventListener("change", (e) => { if (e.target.value !== "") senaryoSec(+e.target.value); });
  $("#dosya-baslangic").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (f && await dosyaOku(f, "baslangic")) yeniGirdi();
  });
  $("#dosya-talepler").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (f && await dosyaOku(f, "talepler")) yeniGirdi();
  });
  const blok = $("#girdi-blok");
  blok.addEventListener("dragover", (e) => { e.preventDefault(); blok.classList.add("surukle"); });
  blok.addEventListener("dragleave", () => blok.classList.remove("surukle"));
  blok.addEventListener("drop", async (e) => {
    e.preventDefault(); blok.classList.remove("surukle");
    let tamam = false;
    for (const f of e.dataTransfer.files) {
      const tur = /\.jsonl$|\.txt$/i.test(f.name) ? "talepler" : "baslangic";
      tamam = (await dosyaOku(f, tur)) || tamam;
    }
    if (tamam) yeniGirdi();
  });

  $$("#politika button").forEach((b) => b.addEventListener("click", () => {
    S.param.politika = b.dataset.deger; paramDegisti();
  }));
  for (const k of $$(".param")) {
    const ad = k.dataset.ad, min = +k.dataset.min, inp = $("input", k);
    const ayarla = (v) => {
      if (!Number.isFinite(v)) return;
      S.param[ad] = Math.max(min, Math.round(v));
      paramDegisti();
    };
    $$("button", k).forEach((b) => b.addEventListener("click", () => {
      const adim = ad === "isci_sayisi" ? 1 : (S.param[ad] >= 50 ? 10 : 5);
      ayarla((S.param[ad] ?? min) + adim * +b.dataset.yon);
    }));
    inp.addEventListener("input", () => { if (inp.value !== "") ayarla(+inp.value); });
    inp.addEventListener("blur", () => { inp.value = S.param[ad]; });
    inp.addEventListener("wheel", (e) => { if (document.activeElement === inp) { e.preventDefault(); ayarla(S.param[ad] - Math.sign(e.deltaY)); } }, { passive: false });
  }
  $("#param-sifirla").addEventListener("click", () => { S.param = { ...S.dosyaParam }; paramDegisti(); });

  // Çizelge
  const ciz = $("#cizelge"), kd = $("#cizelge-kaydir");
  const tAl = (e) => (e.clientX - ciz.getBoundingClientRect().left - ETIKET_G) / S.px;
  let surukleniyor = false;
  ciz.addEventListener("mousedown", (e) => {
    if (!S.sim || e.button !== 0) return;
    const p = e.target.closest(".parca");
    if (p) { talepSec(+p.dataset.no, false); return; }
    surukleniyor = true;
    zamanAyarla(tAl(e));
  });
  addEventListener("mousemove", (e) => { if (surukleniyor) zamanAyarla(tAl(e)); });
  addEventListener("mouseup", () => { surukleniyor = false; });
  ciz.addEventListener("mousemove", (e) => {
    const p = e.target.closest(".parca");
    if (p && !surukleniyor) { balonGoster(e, parcaBalonu(p)); vurgula(+p.dataset.no); }
    else { balonGizle(); vurgula(S.secili); }
  });
  ciz.addEventListener("mouseleave", () => { balonGizle(); vurgula(S.secili); });
  kd.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    yakinlastir(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - kd.getBoundingClientRect().left);
  }, { passive: false });
  $("#yakinlas").addEventListener("click", () => yakinlastir(1.5));
  $("#uzaklas").addEventListener("click", () => yakinlastir(1 / 1.5));
  $("#sigdir").addEventListener("click", () => { S.sigdir = true; cizelgeCiz(); imleciGuncelle(); kd.scrollLeft = 0; });

  $("#an-kaydirici").addEventListener("input", (e) => zamanAyarla(+e.target.value, true));
  $("#an-onceki").addEventListener("click", () => olayaGit(-1));
  $("#an-sonraki").addEventListener("click", () => olayaGit(1));
  $("#an-ilk").addEventListener("click", () => zamanAyarla(0, true));
  $("#an-son").addEventListener("click", () => zamanAyarla(toplamSure(), true));
  addEventListener("keydown", (e) => {
    if (S.sekme !== "sim" || !S.sim) return;
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName) && document.activeElement.type !== "range") return;
    if (e.key === "ArrowRight") { e.preventDefault(); olayaGit(1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); olayaGit(-1); }
  });
  $("#an-icerik").addEventListener("click", (e) => {
    const o = e.target.closest("[data-no]");
    if (o) talepSec(+o.dataset.no, false);
  });

  // Tablo
  $$("#talep-tablosu th[data-alan]").forEach((th) => th.addEventListener("click", () => {
    const alan = th.dataset.alan;
    S.sirala = { alan, yon: S.sirala.alan === alan ? -S.sirala.yon : 1 };
    tabloCiz();
  }));
  $("#talep-tablosu tbody").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-no]");
    if (tr) talepSec(+tr.dataset.no);
  });
  $$("#tablo-filtre button").forEach((b) => b.addEventListener("click", () => {
    S.filtre = b.dataset.deger;
    $$("#tablo-filtre button").forEach((x) => x.classList.toggle("secili", x === b));
    tabloCiz();
  }));
  $("#sonuc-indir").addEventListener("click", () => {
    if (!S.sim) return;
    const satirlar = S.sim.sonuclar.map((s) => JSON.stringify(s)).concat(JSON.stringify({ ozet: S.sim.ozet }));
    indir("sonuclar.jsonl", satirlar.join("\n") + "\n");
  });

  // Karşılaştırma
  $("#yalniz-degisen").addEventListener("change", karsTalepCiz);
  $("#olcu-tablosu").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ac]");
    if (!b) return;
    S.param.politika = b.dataset.ac;
    paramlariGoster();
    sekmeAc("sim");
    simCalistir();
  });

  // Canlı
  $$("#tekrar button").forEach((b) => b.addEventListener("click", () => {
    S.tekrar = +b.dataset.deger;
    $$("#tekrar button").forEach((x) => x.classList.toggle("secili", x === b));
  }));
  $("#canli-baslat").addEventListener("click", canliBaslat);
  $("#gecmis-temizle").addEventListener("click", () => { S.canliGecmis = []; gecmisCiz(); });
  $("#gunluk-indir").addEventListener("click", () => {
    if (S.sonGunluk) indir("gunluk.jsonl", S.sonGunluk.gunluk.map((g) => JSON.stringify(g)).join("\n") + "\n");
  });

  let boyutZamanlayici;
  addEventListener("resize", () => {
    clearTimeout(boyutZamanlayici);
    boyutZamanlayici = setTimeout(() => { if (S.sim && S.sigdir) { cizelgeCiz(); imleciGuncelle(); } }, 120);
  });
}

olaylariBagla();
gecmisCiz();
senaryolariYukle();
