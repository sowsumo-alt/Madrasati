-- Pointage : minutes réglables par école (ouverture avant le début, retard, fermeture).
-- Ajout seulement : trois colonnes avec les valeurs d'aujourd'hui par défaut
-- (10, 5 et 15 minutes). Aucune donnée existante n'est modifiée.

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "checkInOpensBefore" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "checkInLateAfter" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "checkInClosesAfter" INTEGER NOT NULL DEFAULT 15;
