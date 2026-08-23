import type { Combat } from "../storage";

export type EnemyTeamStat = {
  ids: string[];
  encounters: number;
  losses: number;
  lossRate: number;
  score: number;
};

/**
 * Analyse uniquement les compositions ennemies réellement rencontrées.
 *
 * L'ordre des héros ne compte pas :
 * [A,B,C,D,E] === [E,C,A,D,B]
 *
 * Classement :
 *   taux de défaite × √nombre de rencontres
 *
 * Cela donne davantage de poids aux équipes rencontrées souvent,
 * sans laisser une équipe rencontrée 1 ou 2 fois dominer artificiellement.
 */
export function calculateEnemyTeamStats(
  combats: Combat[] | null | undefined
): EnemyTeamStat[] {
  const teams = new Map<
    string,
    {
      ids: string[];
      encounters: number;
      losses: number;
    }
  >();

  /*
   * Sécurité :
   * si combats n'est pas encore disponible ou n'est pas un tableau,
   * on retourne simplement une liste vide au lieu de provoquer
   * un écran noir.
   */
  if (!Array.isArray(combats)) {
    return [];
  }

  for (const combat of combats) {
    if (!Array.isArray(combat.enemy_heroes)) {
      continue;
    }

    if (combat.enemy_heroes.length === 0) {
      continue;
    }

    /*
     * L'ordre des héros ne compte absolument pas.
     *
     * Exemple :
     * A B C D E
     * E C A D B
     *
     * deviennent tous les deux :
     * A B C D E
     */
    const ids = [...combat.enemy_heroes].sort();

    const key = ids.join("|");

    const existing = teams.get(key);

    if (existing) {
      existing.encounters += 1;

      if (!combat.won) {
        existing.losses += 1;
      }
    } else {
      teams.set(key, {
        ids,
        encounters: 1,
        losses: combat.won ? 0 : 1,
      });
    }
  }

return Array.from(teams.values())
  .filter((team) => team.encounters >= 3)
  .map((team) => {
      /*
       * Pourcentage de défaites contre cette composition.
       */
      const lossRate =
        team.encounters > 0
          ? (team.losses / team.encounters) * 100
          : 0;

      /*
       * Score de priorité :
       *
       * taux de défaite × √nombre de rencontres
       *
       * Le nombre de combats donne donc du poids au résultat
       * sans écraser complètement le taux de défaite.
       */
      const score =
        (lossRate / 100) * Math.sqrt(team.encounters);

      return {
        ids: team.ids,
        encounters: team.encounters,
        losses: team.losses,
        lossRate,
        score,
      };
    })
    .sort((a, b) => {
      /*
       * 1. Score de priorité
       */
      if (b.score !== a.score) {
        return b.score - a.score;
      }

      /*
       * 2. Taux de défaite
       */
      if (b.lossRate !== a.lossRate) {
        return b.lossRate - a.lossRate;
      }

      /*
       * 3. Nombre de rencontres
       */
      return b.encounters - a.encounters;
    });
}