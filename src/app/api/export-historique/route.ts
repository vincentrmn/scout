import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { pool, ensureSchema } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const empreinte = (s: string) => createHash("sha256").update(s).digest();

// GET /api/export-historique  (header: x-export-secret)
// Lecture seule, pour la reprise dans le BBI Hub avant l'arrêt de cette
// application : première vue et prix de chaque annonce, recherches enregistrées.
// Sans EXPORT_SECRET posée, la route n'existe pas.
export async function GET(req: NextRequest) {
  const attendu = process.env.EXPORT_SECRET || "";
  if (!attendu) return NextResponse.json({ error: "introuvable" }, { status: 404 });
  if (!timingSafeEqual(empreinte(req.headers.get("x-export-secret") || ""), empreinte(attendu))) {
    return NextResponse.json({ error: "secret invalide" }, { status: 401 });
  }
  try {
    await ensureSchema();
    const annonces = await pool.query(`
      SELECT l.id, CASE WHEN l.source = 'immotop' THEN 'immotop' ELSE 'athome' END AS source,
             CASE WHEN l.alt_source = 'immotop' THEN l.alt_id END AS "immotopId",
             l.url, l.title AS titre, l.price AS prix, l.surface::float8 AS surface, l.commune, l.lat, l.lng,
             l.first_seen AS "premiereVue", l.last_seen AS "derniereVue",
             l.market_status AS statut, COALESCE(l.sold_at, l.gone_at) AS "sortieLe",
             COALESCE((SELECT json_agg(json_build_object('prix', s.price, 'vuLe', to_char(s.seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ORDER BY s.seen_at, s.id)
                         FROM listing_snapshots s WHERE s.listing_id = l.id), '[]'::json) AS "prixVus"
        FROM listings l
       ORDER BY l.first_seen, l.id
    `);
    const recherches = await pool.query(`SELECT id, name AS nom, criteria AS criteres, scoring AS hypotheses FROM configs ORDER BY id`);
    return NextResponse.json({ exporteLe: new Date().toISOString(), recherches: recherches.rows, annonces: annonces.rows });
  } catch (err) {
    console.error("[GET /api/export-historique]", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
