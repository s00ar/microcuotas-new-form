import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash, randomInt } from "node:crypto";

const root = process.argv[2];
const manifest = JSON.parse(fs.readFileSync(root + "/release.json"));
const files = new Map();
for (const f of manifest.files) {
  assert(/^[a-zA-Z0-9_./-]+$/.test(f.path) && !f.path.includes(".."));
  const body = fs.readFileSync(root + "/" + f.path);
  assert.equal(createHash("sha256").update(body).digest("hex"), f.sha256);
  files.set("/" + f.path, body);
}
console.log("Verified", manifest.version, manifest.gitHead);
const site = "https://app.microcuotas.com.ar";
const output = "artifacts/qa/flow-" + Date.now();
fs.mkdirSync(output, { recursive: true });
console.log(output);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const now = new Date();
const period = (offset, states) => ({
  periodo: new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1),
  )
    .toISOString()
    .slice(0, 7)
    .replace("-", ""),
  entidades: states.map((situacion, i) => ({
    entidad: "BANCO QA " + i,
    situacion,
  })),
});
async function run(kind, width) {
  const ctx = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 940 },
    timezoneId: "America/Argentina/Buenos_Aires",
    serviceWorkers: "block",
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(9000);
  const cuil = "00" + randomInt(100000000, 999999999);
  const calls = [],
    queries = new Set();
  const shot = (name) =>
    p.screenshot({
      path: output + "/" + width + "-" + kind + "-" + name + ".png",
      fullPage: true,
    });
  p.on("dialog", async (d) => {
    console.log("dialog", d.message());
    await d.dismiss();
  });
  const headers = {
    "access-control-allow-origin": site,
    "access-control-allow-credentials": "true",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  };
  // Emulate the Firestore Listen transport with an empty result set.
  let seq = 0;
  const pending = [];
  await ctx.route("**/*", async (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      path = u.pathname;
    if (req.method() === "OPTIONS") return r.fulfill({ headers, status: 204 });
    if (
      u.origin === site &&
      req.method() === "GET" &&
      (path === "/" || files.has(path))
    ) {
      const key = path === "/" ? "/index.html" : path;
      return r.fulfill({
        body: files.get(key),
        contentType: key.endsWith(".js")
          ? "application/javascript"
          : key.endsWith(".css")
            ? "text/css"
            : key.endsWith(".html")
              ? "text/html"
              : "application/octet-stream",
      });
    }
    if (path.endsWith("/submitSolicitud")) {
      calls.push(req.postDataJSON().data);
      return r.fulfill({
        headers,
        json: { result: { applicationId: "qa-offline" } },
      });
    }
    if (
      u.searchParams.has("historico") &&
      u.searchParams.get("cuil") === cuil
    ) {
      const hist = u.searchParams.get("historico") === "1";
      queries.add(Number(hist));
      if (
        kind === "sin_conexion" ||
        (hist && kind === "sin_historial") ||
        (!hist && kind === "sin_actual")
      )
        return r.fulfill({ headers, status: 404, json: { error: "QA" } });
      const states =
        kind === "bcra_mora_activa"
          ? [3]
          : kind === "bcra_demasiados_activos"
            ? [1, 1, 1, 1, 1, 1]
            : [1];
      const periodos = kind === "bcra_sin_productos" ? [] : [period(0, states)];
      if (hist && kind === "bcra_sin_datos")
        periodos.splice(0, 1, period(-15, [1]));
      if (hist && kind === "bcra_mora_historica")
        periodos.push(period(-1, [3]));
      return r.fulfill({
        headers,
        json: {
          status: 200,
          results: {
            denominacion: "PERSONA QA",
            identificacion: Number(cuil),
            periodos,
          },
        },
      });
    }
    if (path.endsWith("/Listen/channel")) {
      const frame = (a) => {
        const s = JSON.stringify(a);
        return s.length + "\n" + s;
      };
      if (req.method() === "POST") {
        const data = new URLSearchParams(req.postData());
        for (const [k, v] of data)
          if (k.endsWith("__data__")) {
            const { addTarget: t } = JSON.parse(v);
            if (t) pending.push(t.targetId);
          }
        const first = !u.searchParams.has("SID");
        if (first) seq = 0;
        return r.fulfill({
          headers,
          body: frame(
            first ? [[seq++, ["c", "qa", "", 8, 12, 30000]]] : [1, seq, 0],
          ),
        });
      }
      while (!pending.length && !p.isClosed())
        await new Promise((resolve) => setTimeout(resolve, 30));
      if (p.isClosed()) return;
      const changes = [];
      for (const id of pending.splice(0)) {
        for (const type of ["ADD", "CURRENT"])
          changes.push([
            seq++,
            [{ targetChange: { targetChangeType: type, targetIds: [id] } }],
          ]);
      }
      changes.push([
        seq++,
        [
          {
            targetChange: {
              targetChangeType: "NO_CHANGE",
              readTime: new Date().toISOString(),
            },
          },
        ],
      ]);
      return r.fulfill({ headers, body: frame(changes) });
    }
    return r.abort();
  });
  const click = () => p.locator("button.verification__btn").first().click();
  try {
    await p.goto(site);
    await click();
    await p.locator("[type=date]").fill("1986-05-10");
    await click();
    await p.getByPlaceholder("Ingrese su CUIL").fill(cuil);
    await click();
    if (["sin_historial", "sin_conexion"].includes(kind))
      await p.getByPlaceholder("Nombre y apellido").fill("PERSONA QA");
    await p.locator(".verification__highlight").waitFor();
    await p.getByRole("button", { name: /Sí, confirmo/ }).click();
    assert.equal(queries.size, 2);
    if (kind.startsWith("bcra_")) {
      await p.locator(".rejection-modal__message").waitFor();
      assert(
        (await p.locator(".rejection-modal__message").innerText()).trim()
          .length > 10,
      );
      await shot("rechazo");
      await p.getByText("Cerrar", { exact: true }).click();
      assert.equal(calls[0]?.motivoRechazoCodigo, kind);
      assert.equal(calls[0].estado, "rechazada");
    } else {
      const notice = p.locator(".verification__ownership-notice"),
        tel = p.locator("[type=tel]"),
        email = p.locator("[type=email]");
      await notice.waitFor();
      assert.match(await notice.innerText(), /titular/);
      const box = p.getByRole("checkbox"),
        send = p.locator("button[type=submit]");
      for (const input of [tel, email])
        assert((await notice.boundingBox()).y < (await input.boundingBox()).y);
      assert(await send.isDisabled());
      await shot("paso5");
      await tel.fill("1123456789");
      await email.fill("qa" + cuil + "@example.invalid");
      await box.check();
      assert(await send.isEnabled());
      await box.uncheck();
      assert(await send.isDisabled());
      await box.check();
      await send.click();
      const title = await p.locator(".success-title").innerText();
      await shot("final");
      assert.equal(
        calls[0].estado,
        kind === "preaprobada" ? "aceptada" : "pendiente",
      );
      assert.equal(calls[0].titularidadConfirmada, true);
      const wa = p.locator('.verification__actions a[href*="wa.me"]');
      if (kind === "preaprobada") {
        assert.match(title, /preaprobada/);
        assert.equal(calls[0].bcraDeudaHistoricaVerificada, true);
        assert.equal(calls[0].bcraDeudaActualVerificada, true);
        assert.equal(
          new URL(await wa.getAttribute("href")).searchParams.get("text"),
          "Mi solicitud de préstamo personal fue preaprobada y deseo continuar con el proceso.",
        );
      } else {
        assert.match(title, /pendiente/);
        assert.equal(
          calls[0].bcraDeudaHistoricaVerificada,
          kind === "sin_actual",
        );
        assert.equal(
          calls[0].bcraDeudaActualVerificada,
          kind === "sin_historial",
        );
        assert.equal(await wa.count(), 0);
        await p.getByText("Finalizar", { exact: true }).click();
        await p.waitForURL(site + "/");
      }
    }
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cuil, cuil);
    assert.equal(
      await p.evaluate(
        () =>
          window.dataLayer?.filter(
            (item) => item.event === "solicitud_preaprobada",
          ).length || 0,
      ),
      kind === "preaprobada" ? 1 : 0,
    );
    console.log("PASS", width, kind);
  } catch (e) {
    console.log(
      "FAIL",
      kind,
      p.url(),
      (await p.locator("body").innerText()).slice(-350),
      calls.map((c) => [c.estado, c.motivoRechazoCodigo]),
    );
    throw e;
  } finally {
    await ctx.close();
  }
}
try {
  for (const width of [390, 1600]) {
    for (const kind of [
      "preaprobada",
      "bcra_mora_activa",
      "bcra_mora_historica",
      "bcra_sin_productos",
      "bcra_demasiados_activos",
      "bcra_sin_datos",
      "sin_historial",
      "sin_actual",
      "sin_conexion",
    ])
      await run(kind, width);
  }
} finally {
  await browser.close();
}
