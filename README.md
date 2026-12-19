# NitroNation Gearbox Lab

Calculateur web de réglage de transmission pour les courses de 1 mile dans Nitro Nation.

## Lancer en local

```bash
npm install
npm run dev
```

## Nouveau modèle de test

Le calculateur accepte maintenant des points distincts de courbe moteur :
- couple au régime bas ;
- montée vers le couple maximal ;
- plateau de couple ;
- couple après la chute ;
- puissance au régime bas, puissance maximale et puissance après la chute ;
- durée fixe de coupure pendant un changement de rapport, propre à la voiture.

Les courbes sont interpolées linéairement entre les points saisis. Le régime de passage est estimé en comparant le couple moteur multiplié par le rapport de boîte avant et après le changement, à vitesse de véhicule identique. La puissance reste une information secondaire.

Cette version de test conserve volontairement les rapports et le rapport final saisis. Elle ne prétend pas encore simuler un temps exact sur 1 mile : le jeu ne fournit pas le poids, le rayon des roues, les pertes ni les limites d'adhérence. Ces paramètres ne doivent pas être inventés. Les prochains essais chronométrés serviront à calibrer le modèle avant d'activer une optimisation complète des rapports.

Tous les calculs restent dans le navigateur : aucune base de données ni compte utilisateur.
