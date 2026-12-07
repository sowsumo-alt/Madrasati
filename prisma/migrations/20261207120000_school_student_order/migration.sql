-- Ordre des élèves réglable par école (Paramètres) : par matricule (défaut) ou alphabétique.
-- Ajout seulement : une colonne avec une valeur par défaut, aucune donnée existante
-- n'est modifiée ni supprimée. Toutes les écoles restent rangées par matricule.

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "studentOrder" TEXT NOT NULL DEFAULT 'MATRICULE';
