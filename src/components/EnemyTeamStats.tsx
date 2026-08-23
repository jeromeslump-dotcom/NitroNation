import { ArrowLeft, Swords, Trophy } from "lucide-react";

import { HEROES } from "../heroes";
import {
  calculateEnemyTeamStats,
  type EnemyTeamStat,
} from "../utils/enemyTeamStats";

import type { Combat } from "../storage";

type EnemyTeamStatsProps = {
  combats: Combat[];
  onBack: () => void;
};

export default function EnemyTeamStats({
  combats,
  onBack,
}: EnemyTeamStatsProps) {
  const teams = calculateEnemyTeamStats(combats);

  return (
    <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="min-h-full flex items-center justify-center py-6">
        <div className="w-full max-w-5xl rounded-2xl border border-white/10 bg-[#111318] shadow-2xl overflow-hidden">
          {/* =================================================
              HEADER
              ================================================= */}

          <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/10 border border-amber-400/20">
                <Swords className="h-5 w-5 text-amber-400" />
              </div>

              <div>
                <h2 className="text-lg font-bold text-white">
                  Équipes rencontrées
                </h2>

                <p className="text-xs text-white/40">
                  Compositions ennemies classées selon leur difficulté
                </p>
              </div>
            </div>

            <button
              onClick={onBack}
              className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors"
              title="Retour"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          </div>

          {/* =================================================
              CONTENT
              ================================================= */}

          <div className="p-5">
            {teams.length === 0 ? (
              <div className="py-12 text-center">
                <Swords className="h-8 w-8 mx-auto mb-3 text-white/20" />

                <p className="text-sm text-white/50">
                  Aucune équipe ennemie rencontrée.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {teams.map((team, index) => (
                  <EnemyTeamRow
                    key={team.ids.join("|")}
                    team={team}
                    rank={index + 1}
                  />
                ))}
              </div>
            )}
          </div>

          {/* =================================================
              FOOTER
              ================================================= */}

          <div className="flex items-center justify-between px-5 py-4 border-t border-white/10 bg-white/[0.02]">
            <span className="text-xs text-white/30">
              {teams.length} équipe
              {teams.length > 1 ? "s" : ""} différente
              {teams.length > 1 ? "s" : ""}
            </span>

            <button
              onClick={onBack}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-white/60 hover:bg-white/10 hover:text-white transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              Retour au Admin Panel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   LIGNE D'UNE ÉQUIPE
   ========================================================= */

function EnemyTeamRow({
  team,
  rank,
}: {
  team: EnemyTeamStat;
  rank: number;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 hover:bg-white/[0.04] transition-colors">
      <div className="flex items-center gap-4">
        {/* RANG */}

        <div className="w-8 shrink-0 text-center">
          <span className="text-sm font-bold text-white/40">
            #{rank}
          </span>
        </div>

        {/* ÉQUIPE */}

        <div className="flex-1 min-w-0">
          <div className="grid grid-cols-5 gap-2 max-w-[500px]">
            {team.ids.map((id) => {
              const hero = HEROES.find((h) => h.id === id);

              if (!hero) {
                return (
                  <div
                    key={id}
                    className="aspect-square rounded-xl border border-white/10 bg-white/[0.02]"
                  />
                );
              }

              return (
                <div
                  key={id}
                  className="relative aspect-square rounded-xl overflow-hidden border border-white/10"
                  title={hero.name}
                >
                  <img
                    src={hero.img}
                    alt={hero.name}
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover"
                  />

                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />

                  <span className="absolute bottom-1 left-1 right-1 text-[9px] sm:text-[10px] font-bold text-center text-white truncate">
                    {hero.name}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* STATISTIQUES */}

        <div className="shrink-0 w-[150px] sm:w-[190px]">
          <div className="grid grid-cols-2 gap-2">
            {/* COMBATS */}

            <div className="rounded-xl bg-white/[0.03] border border-white/10 px-2 py-2 text-center">
              <div className="text-[9px] uppercase tracking-wider text-white/30">
                Combats
              </div>

              <div className="text-lg font-bold text-white">
                {team.encounters}
              </div>
            </div>

            {/* DÉFAITES */}

            <div className="rounded-xl bg-rose-500/[0.06] border border-rose-500/20 px-2 py-2 text-center">
              <div className="text-[9px] uppercase tracking-wider text-white/30">
                Défaites
              </div>

              <div className="text-lg font-bold text-rose-300">
                {team.losses}
              </div>
            </div>
          </div>

          {/* TAUX */}

          <div className="mt-2 flex items-center justify-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 text-rose-400" />

            <span className="text-xs font-bold text-rose-300">
              {team.lossRate.toFixed(1)}% de défaites
            </span>
          </div>

          {/* SCORE */}

          <div className="mt-1 text-center text-[9px] text-white/25">
            Score : {team.score.toFixed(3)}
          </div>
        </div>
      </div>
    </div>
  );
}