import { useEffect, useMemo, useState } from "react";

import { Trash2, X, User } from "lucide-react";

import { HEROES, type Hero } from "../heroes";
import { supabase } from "../storage";

type Combat = {
  id: string;
  user_id: string;
  created_by: string;
  status: "active" | "removed";
  enemy_heroes: string[];
  my_heroes: string[];
  won: boolean;
  created_at: string;
};

type Profile = {
  id: string;
  display_name: string | null;
};

type CombatHistoryProps = {
  combats: Combat[];
  loadingHistory: boolean;
  showHistory: boolean;
  setShowHistory: (value: boolean) => void;
  deleteCombat: (id: string) => void;
};

export default function CombatHistory({
  combats,
  loadingHistory,
  showHistory,
  setShowHistory,
  deleteCombat,
}: CombatHistoryProps) {
  const [profiles, setProfiles] = useState<Profile[]>([]);

  /* =========================================================
     UTILISATEURS AYANT ENREGISTRÉ LES COMBATS
     ========================================================= */

  const creatorIds = useMemo(
    () => [...new Set(combats.map((combat) => combat.created_by).filter(Boolean))],
    [combats]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadProfiles() {
      if (creatorIds.length === 0) {
        setProfiles([]);
        return;
      }

      const { data, error } = await supabase
        .from("profiles")
        .select("id, display_name")
        .in("id", creatorIds);

      if (error) {
        console.error("Erreur chargement des utilisateurs de l'historique :", error);

        if (!cancelled) {
          setProfiles([]);
        }

        return;
      }

      if (!cancelled) {
        setProfiles((data ?? []) as Profile[]);
      }
    }

    loadProfiles();

    return () => {
      cancelled = true;
    };
  }, [creatorIds]);

  function getProfileName(userId: string): string {
    return (
      profiles.find((profile) => profile.id === userId)?.display_name?.trim() ||
      "Utilisateur"
    );
  }

  function getHero(id: string): Hero | undefined {
    return HEROES.find((hero) => hero.id === id);
  }

  if (!showHistory) {
    return null;
  }

  return (
    <div className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-white/80">
          Historique des combats
        </h3>

        <button
          onClick={() => setShowHistory(false)}
          className="text-white/40 hover:text-white"
          title="Fermer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {loadingHistory ? (
        <p className="text-center text-white/40 text-sm py-4">Chargement...</p>
      ) : combats.length === 0 ? (
        <p className="text-center text-white/40 text-sm py-4">
          Aucun combat enregistré. Clique sur « Enregistrer un combat passé »
          pour commencer.
        </p>
      ) : (
        <div className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
          {combats.map((combat) => (
            <div
              key={combat.id}
              className="rounded-xl bg-white/[0.035] border border-white/10 p-3"
            >
              <div className="flex items-start gap-3">
                {/* RESULTAT + DATE */}
                <div className="shrink-0 flex flex-col items-center gap-2 min-w-[76px]">
                  <span
                    className={`text-[10px] font-bold px-2 py-1 rounded ${
                      combat.won
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {combat.won ? "VICTOIRE" : "DÉFAITE"}
                  </span>

                  <span className="text-[10px] text-white/40 whitespace-nowrap text-center">
                    {new Date(combat.created_at).toLocaleDateString("fr-FR", {
                      day: "2-digit",
                      month: "short",
                    })}
                    {" · "}
                    {new Date(combat.created_at).toLocaleTimeString("fr-FR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>

                {/* EQUIPES */}
                <div className="flex-1 min-w-0 space-y-2">
                  {/* ENNEMIS */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] text-white/40 w-[52px] shrink-0">
                      Ennemis
                    </span>

                    {combat.enemy_heroes.map((id) => {
                      const hero = getHero(id);

                      return hero ? (
                        <div
                          key={id}
                          className="flex items-center gap-1.5 rounded-lg bg-black/20 border border-white/5 px-1.5 py-1"
                          title={hero.name}
                        >
                          <img
                            src={hero.img}
                            alt={hero.name}
                            className="h-8 w-8 rounded-md object-cover shrink-0"
                          />
                          <span className="text-[10px] text-white/70 max-w-[72px] truncate">
                            {hero.name}
                          </span>
                        </div>
                      ) : null;
                    })}
                  </div>

                  {/* MON EQUIPE */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] text-white/40 w-[52px] shrink-0">
                      Mon équipe
                    </span>

                    {combat.my_heroes.map((id) => {
                      const hero = getHero(id);

                      return hero ? (
                        <div
                          key={id}
                          className="flex items-center gap-1.5 rounded-lg bg-black/20 border border-white/5 px-1.5 py-1"
                          title={hero.name}
                        >
                          <img
                            src={hero.img}
                            alt={hero.name}
                            className="h-8 w-8 rounded-md object-cover shrink-0"
                          />
                          <span className="text-[10px] text-white/70 max-w-[72px] truncate">
                            {hero.name}
                          </span>
                        </div>
                      ) : null;
                    })}
                  </div>

                  {/* UTILISATEUR */}
                  <div className="flex items-center gap-1.5 pt-1 text-[10px] text-white/40">
                    <User className="h-3 w-3" />
                    <span>Enregistré par :</span>
                    <span className="text-white/70 font-medium">
                      {getProfileName(combat.created_by)}
                    </span>
                  </div>
                </div>

                {/* SUPPRESSION */}
                <button
                  onClick={() => deleteCombat(combat.id)}
                  className="shrink-0 text-white/30 hover:text-rose-400 hover:bg-rose-400/10 transition-colors p-2 rounded-lg"
                  title="Supprimer ce combat"
                  aria-label="Supprimer ce combat"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
