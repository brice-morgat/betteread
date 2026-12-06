/** Thèmes de départ proposés à la création d'une liste (rien n'est créé tant qu'on ne valide pas). */
export interface ListTemplate {
  name: string;
  description: string;
}

export const LIST_TEMPLATES: ListTemplate[] = [
  { name: "Médiéval", description: "Chevaliers, châteaux et intrigues de cour." },
  { name: "Romance historique", description: "Amours et destins à travers les siècles." },
  { name: "Fantasy épique", description: "Quêtes, royaumes et grandes batailles." },
  { name: "Enemies to lovers", description: "De la rivalité à la passion." },
  { name: "Slow burn", description: "Des histoires d'amour qui prennent leur temps." },
  { name: "Polars nordiques", description: "Enquêtes sombres et paysages glacés." },
  { name: "Classiques à relire", description: "Les grands livres qui méritent une seconde lecture." },
  { name: "Science-fiction à découvrir", description: "Futurs, espace et grandes idées." },
  { name: "Feel-good / cosy", description: "Des lectures douces et réconfortantes." },
  { name: "Lectures de l'été", description: "Des livres à emporter en vacances." },
  { name: "Jeunesse et famille", description: "À partager avec les plus jeunes." },
  { name: "Envies du moment", description: "Ce qui me tente en ce moment." },
];
