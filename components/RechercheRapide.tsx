'use client';

// Recherche rapide (en-tête) : taper un numéro de commande, de facture ou une référence
// produit affiche aussitôt les résultats ; un clic (ou Entrée) ouvre la fiche.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, badgeClass, fcfa, nomClient } from '@/lib/client';
import { IconInvoice, IconOrders, IconSearch, IconTag } from './icons';

type Resultat = {
  key: string;
  href: string;
  icon: React.ComponentType<any>;
  titre: string;
  detail: string;
  badge?: string;
  montant?: string;
};
type Groupe = { label: string; items: Resultat[] };

export default function RechercheRapide() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [groupes, setGroupes] = useState<Groupe[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [actif, setActif] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const boite = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const requete = useRef(0);

  const items = groupes.flatMap((g) => g.items);

  // Recherche pendant la saisie (petite temporisation pour ne pas surcharger le serveur)
  useEffect(() => {
    const terme = q.trim();
    if (!terme) { setGroupes([]); setChargement(false); return; }
    setChargement(true);
    const n = ++requete.current;
    const t = setTimeout(async () => {
      try {
        const r = await api(`/api/recherche?q=${encodeURIComponent(terme)}`);
        if (n !== requete.current) return;
        setGroupes(construire(r));
        setActif(0);
      } catch {
        if (n === requete.current) setGroupes([]);
      } finally {
        if (n === requete.current) setChargement(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  // Raccourcis clavier : Ctrl+K ou « / » pour aller dans la recherche
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement;
      const saisie = ['INPUT', 'TEXTAREA', 'SELECT'].includes(cible.tagName) || cible.isContentEditable;
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !saisie)) {
        e.preventDefault();
        champ.current?.focus();
        champ.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Fermeture au clic en dehors ; la liste suit le champ (l'en-tête masque ce qui dépasse)
  useEffect(() => {
    if (!ouvert) return;
    const placer = () => {
      const r = boite.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 6, left: r.left, width: Math.max(r.width, Math.min(420, window.innerWidth - r.left - 10)) });
    };
    const dehors = (e: MouseEvent) => { if (!boite.current?.contains(e.target as Node)) setOuvert(false); };
    placer();
    window.addEventListener('resize', placer);
    document.addEventListener('mousedown', dehors);
    return () => {
      window.removeEventListener('resize', placer);
      document.removeEventListener('mousedown', dehors);
    };
  }, [ouvert]);

  function ouvrir(r: Resultat) {
    setOuvert(false);
    setQ('');
    champ.current?.blur();
    router.push(r.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOuvert(true); setActif((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[actif]) ouvrir(items[actif]); }
    else if (e.key === 'Escape') { setOuvert(false); champ.current?.blur(); }
  }

  const terme = q.trim();
  let i = -1;

  return (
    <div className="qsearch" ref={boite}>
      <IconSearch />
      <input
        ref={champ}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOuvert(true); }}
        onFocus={() => setOuvert(true)}
        onKeyDown={onKeyDown}
        placeholder="N° commande, facture ou produit…"
        aria-label="Recherche rapide par numéro"
        autoComplete="off"
        spellCheck={false}
      />
      <kbd className="hide-sm">Ctrl K</kbd>

      {ouvert && terme && pos && (
        <div className="qsearch-pop" style={{ top: pos.top, left: pos.left, width: pos.width }}>
          {groupes.length === 0 ? (
            <div className="qsearch-empty">{chargement ? 'Recherche…' : `Aucun résultat pour « ${terme} ».`}</div>
          ) : groupes.map((g) => (
            <div key={g.label}>
              <div className="qsearch-h">{g.label}</div>
              {g.items.map((r) => {
                i++;
                const idx = i;
                const I = r.icon;
                return (
                  <button key={r.key} type="button" className={`qsearch-item ${idx === actif ? 'on' : ''}`}
                    onMouseEnter={() => setActif(idx)} onMouseDown={(e) => e.preventDefault()} onClick={() => ouvrir(r)}>
                    <I />
                    <span className="t">
                      <b>{r.titre}</b>
                      <small>{r.detail}</small>
                    </span>
                    <span className="m">
                      {r.montant && <span>{r.montant}</span>}
                      {r.badge && <span className={badgeClass(r.badge)}>{r.badge}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function construire(r: any): Groupe[] {
  const g: Groupe[] = [];
  if (r.commandes?.length) g.push({
    label: 'Commandes',
    items: r.commandes.map((c: any) => ({
      key: `c${c.id}`, href: `/commandes?id=${c.id}`, icon: IconOrders,
      titre: c.numero, detail: nomClient(c.client) || '—', badge: c.statut, montant: fcfa(c.montant_total),
    })),
  });
  if (r.factures?.length) g.push({
    label: 'Factures',
    items: r.factures.map((f: any) => ({
      key: `f${f.id}`, href: `/facturation?id=${f.id}`, icon: IconInvoice,
      titre: f.numero, detail: nomClient(f.client) || '—', badge: f.statut, montant: fcfa(f.montant_ttc),
    })),
  });
  if (r.produits?.length) g.push({
    label: 'Produits',
    items: r.produits.map((p: any) => ({
      key: `p${p.id}`, href: `/produits?id=${p.id}`, icon: IconTag,
      titre: p.reference || '—', detail: p.designation, montant: `${fcfa(p.prix_unitaire)} / ${p.unite}`,
      badge: p.actif ? undefined : 'Inactif',
    })),
  });
  return g;
}
