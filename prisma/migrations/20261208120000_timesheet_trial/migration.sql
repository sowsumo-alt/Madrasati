-- Pointage : essai gratuit de 15 jours posé par le Super Admin, puis payant.
-- Ajout seulement : une colonne vide. Les écoles où le Pointage est déjà
-- activé restent ouvertes, sans date de fin (comme un module payant).

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "timesheetTrialEndsAt" TIMESTAMP(3);
