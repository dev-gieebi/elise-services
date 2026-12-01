import { NextRequest, NextResponse } from 'next/server';
import { handle, requireUser } from '@/lib/auth';
import { db } from '@/lib/supabase';

// Recherche rapide par numéro : commandes (CMD-…), factures (FAC-…) et produits (PRD-…).
// On peut taper le numéro complet (« FAC-2026-0012 »), seulement les chiffres (« 12 »),
// ou le préfixe suivi des chiffres (« cmd 12 ») pour ne chercher que dans une rubrique.

const LIMITE = 6;
const clean = (s: string) => s.replace(/[%,()*\\]/g, ' ').trim();

type Cible = 'commandes' | 'factures' | 'produits';
const PREFIXES: Record<string, Cible> = { CMD: 'commandes', FAC: 'factures', PRD: 'produits' };

const SOURCES: Record<Cible, { select: string; col: string; autres?: string[] }> = {
  commandes: { select: 'id, numero, statut, montant_total, date_commande, client:clients(nom, prenom)', col: 'numero' },
  factures: { select: 'id, numero, statut, montant_ttc, date_facture, client:clients(nom, prenom)', col: 'numero' },
  produits: { select: 'id, reference, designation, prix_unitaire, unite, actif', col: 'reference', autres: ['designation'] },
};

async function chercher(cible: Cible, terme: string) {
  const { select, col, autres = [] } = SOURCES[cible];
  const contient = db().from(cible).select(select)
    .or([col, ...autres].map((c) => `${c}.ilike.%${terme}%`).join(','))
    .order('id', { ascending: false }).limit(20);
  // Chiffres seuls : on va aussi chercher le numéro exact (« 12 » → …-0012), même ancien
  const exact = /^\d+$/.test(terme)
    ? db().from(cible).select(select).ilike(col, `%-${terme.padStart(4, '0')}`)
      .order('id', { ascending: false }).limit(LIMITE)
    : null;

  const [a, b] = await Promise.all([contient, exact]);
  if (a.error) throw a.error;
  if (b?.error) throw b.error;

  const vus = new Set<number>();
  const rows = [...((b?.data as any[]) || []), ...((a.data as any[]) || [])]
    .filter((r) => !vus.has(r.id) && vus.add(r.id));

  // Les correspondances exactes passent en premier
  const T = terme.toUpperCase();
  const n = /^\d+$/.test(terme) ? Number(terme) : null;
  const score = (r: any) => {
    const v = String(r[col] || '').toUpperCase();
    if (v === T || v.endsWith('-' + T)) return 0;
    if (n !== null && Number(v.split('-').pop()) === n) return 1;
    if (v.includes(T)) return 2;
    return 3; // trouvé par la désignation
  };
  return rows.sort((x, y) => score(x) - score(y)).slice(0, LIMITE);
}

export const GET = handle(async (req: NextRequest) => {
  await requireUser();
  const q = clean(req.nextUrl.searchParams.get('q') || '');
  const res: Record<Cible, any[]> = { commandes: [], factures: [], produits: [] };
  if (!q) return NextResponse.json(res);

  // Un préfixe (CMD, FAC, PRD) limite la recherche à une seule rubrique
  const prefixe = q.toUpperCase().match(/^(CMD|FAC|PRD)\b/)?.[1];
  const seule = prefixe ? PREFIXES[prefixe] : null;
  // « CMD-12 » ou « fac 12 » → on cherche « 12 » ; « CMD » seul → tous les numéros CMD
  const terme = (prefixe && q.slice(3).replace(/^[\s-]+/, '')) || q;

  const cibles = (Object.keys(res) as Cible[]).filter((c) => !seule || seule === c);
  const trouves = await Promise.all(cibles.map((c) => chercher(c, terme)));
  cibles.forEach((c, i) => { res[c] = trouves[i]; });
  return NextResponse.json(res);
});
