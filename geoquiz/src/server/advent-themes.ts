// Thèmes du calendrier de l'Avent : côté serveur seulement, pour ne jamais dévoiler une case à l'avance.
import type { Names } from '../shared/protocol';

const n = (fr: string, en: string, es: string, ar: string): Names => ({ fr, en, es, ar });

/** Thèmes de la banque Noël 2026 : culture générale d'abord, de plus en plus Noël ensuite.
 *  Le thème d'une case n'est envoyé au navigateur qu'une fois la case ouverte (effet surprise). */
export const ADVENT_THEMES: { e: string; n: Names }[] = [
  { e: '🧠', n: n('Culture générale', 'General knowledge', 'Cultura general', 'General knowledge') },
  { e: '🌍', n: n('Tour du monde', 'Around the world', 'La vuelta al mundo', 'Around the world') },
  { e: '🐾', n: n('Le monde animal', 'The animal world', 'El mundo animal', 'The animal world') },
  { e: '🎬', n: n('Cinéma et séries', 'Films and series', 'Cine y series', 'Films and series') },
  { e: '🎵', n: n('Musique pour tous les âges', 'Music for all ages', 'Música para todas las edades', 'Music for all ages') },
  { e: '🍽️', n: n('Gastronomie du monde', 'World food', 'Gastronomía del mundo', 'World food') },
  { e: '🏆', n: n('Sports et champions', 'Sports and champions', 'Deportes y campeones', 'Sports and champions') },
  { e: '🧩', n: n('Logique et énigmes', 'Logic and riddles', 'Lógica y acertijos', 'Logic and riddles') },
  { e: '🧸', n: n('Jouets de notre enfance', 'Childhood toys', 'Juguetes de nuestra infancia', 'Childhood toys') },
  { e: '🐻‍❄️', n: n('Les animaux du froid', 'Animals of the cold', 'Los animales del frío', 'Animals of the cold') },
  { e: '⛷️', n: n('Sports d\'hiver', 'Winter sports', 'Deportes de invierno', 'Winter sports') },
  { e: '🏔️', n: n('Les merveilles de l\'hiver', 'Winter wonders', 'Las maravillas del invierno', 'Winter wonders') },
  { e: '🔬', n: n('La science de l\'hiver', 'The science of winter', 'La ciencia del invierno', 'The science of winter') },
  { e: '🍫', n: n('Chocolats et gourmandises', 'Chocolate and treats', 'Chocolates y golosinas', 'Chocolate and treats') },
  { e: '🧚', n: n('Contes et univers féeriques', 'Fairy tales and magical worlds', 'Cuentos y mundos mágicos', 'Fairy tales and magical worlds') },
  { e: '🎁', n: n('Marques et cadeaux', 'Brands and gifts', 'Marcas y regalos', 'Brands and gifts') },
  { e: '🎥', n: n('Le cinéma de Noël', 'Christmas films', 'El cine de Navidad', 'Christmas films') },
  { e: '🎶', n: n('Les musiques de Noël', 'Christmas music', 'La música de Navidad', 'Christmas music') },
  { e: '🌍', n: n('Noël autour du monde', 'Christmas around the world', 'La Navidad en el mundo', 'Christmas around the world') },
  { e: '🍪', n: n('Les saveurs de Noël', 'Christmas flavours', 'Los sabores de la Navidad', 'Christmas flavours') },
  { e: '📜', n: n('L\'histoire et les origines de Noël', 'The history and origins of Christmas', 'La historia y los orígenes de la Navidad', 'The history and origins of Christmas') },
  { e: '✨', n: n('Les symboles et décorations de Noël', 'Christmas symbols and decorations', 'Símbolos y decoraciones de Navidad', 'Christmas symbols and decorations') },
  { e: '🦌', n: n('L\'univers du Père Noël', 'The world of Santa Claus', 'El universo de Papá Noel', 'The world of Santa Claus') },
  { e: '🎄', n: n('Le grand quiz de Noël', 'The great Christmas quiz', 'El gran quiz de Navidad', 'The great Christmas quiz') },
];

