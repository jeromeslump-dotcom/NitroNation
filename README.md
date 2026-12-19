# NitroNation Gearbox Lab

Calculateur web de réglage de transmission pour les courses de 1 mile dans Nitro Nation.

## Lancer en local

```bash
npm install
npm run dev
```

## Construire

```bash
npm run build
```

## À propos du modèle

Les valeurs saisies ne décrivent pas une courbe moteur complète. Le calculateur utilise donc une courbe estimée pour proposer des rapports et des régimes de passage. Ces résultats sont des hypothèses de départ à vérifier en jeu, pas des mesures exactes de la physique de Nitro Nation.

Le retour de course (dernier rapport et régime à l'arrivée) sert à ajuster le rapport final de manière indicative. Les calculs restent entièrement dans le navigateur : aucune base de données ni compte utilisateur.
