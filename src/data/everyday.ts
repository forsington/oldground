/** Everyday words, in the singular, that the database has no common name for or files under something narrower. */
export const EVERYDAY: Record<string, string[]> = {
  fish: ['Actinopterygii', 'Chondrichthyes', 'Placodermi'],
  trex: ['Tyrannosaurus rex', 'Tyrannosaurus'], tyrannosaur: ['Tyrannosauridae'], raptor: ['Dromaeosauridae'], velociraptor: ['Velociraptor'],
  'long-necked dinosaur': ['Sauropoda'], pterodactyl: ['Pterosauria'], brontosaurus: ['Brontosaurus', 'Apatosaurus'],
  crocodile: ['Crocodylia'], alligator: ['Alligatoridae'], amphibian: ['Amphibia'], reptile: ['Reptilia'],
  coral: ['Anthozoa'], brachiopod: ['Brachiopoda'], bryozoan: ['Bryozoa'], starfish: ['Asteroidea'], 'sea scorpion': ['Eurypterida'],
  eurypterid: ['Eurypterida'], belemnite: ['Belemnoidea'], ammonoid: ['Ammonoidea'], squid: ['Teuthida', 'Coleoidea'], nautilus: ['Nautilida'],
  mollusc: ['Mollusca'], mollusk: ['Mollusca'], shell: ['Mollusca'], arthropod: ['Arthropoda'], crustacean: ['Crustacea'], bug: ['Hemiptera'],
  worm: ['Annelida'], conodont: ['Conodonta'], placoderm: ['Placodermi'], foraminifera: ['Foraminifera'], plankton: ['Foraminifera', 'Radiolaria'],
  plant: ['Plantae'], tree: ['Pinophyta', 'Magnoliopsida'], flower: ['Angiospermae', 'Magnoliopsida'], moss: ['Bryophyta'], fungus: ['Fungi'], fungi: ['Fungi'],
  horsetail: ['Equisetopsida', 'Equisetales'], cycad: ['Cycadales', 'Cycadopsida'], animal: ['Animalia'],
  human: ['Homo', 'Homo sapiens'], hominin: ['Hominini', 'Hominidae'], neanderthal: ['Homo neanderthalensis'], ape: ['Hominoidea'],
  dog: ['Canidae'], wolf: ['Canis', 'Canis lupus'], cat: ['Felidae'], cow: ['Bovidae'], hyena: ['Hyaenidae'], rhino: ['Rhinocerotidae'], hippo: ['Hippopotamidae'],
  sloth: ['Folivora', 'Megatheriidae'], 'ground sloth': ['Megatheriidae', 'Folivora'], sabertooth: ['Smilodon'], 'saber tooth': ['Smilodon'],
  'sabre-toothed cat': ['Smilodon'], 'saber-toothed tiger': ['Smilodon'], 'sabre-toothed tiger': ['Smilodon'], armadillo: ['Dasypodidae'], mastodon: ['Mammutidae'],
};

/** The word as typed, then what it may be the plural of. */
export function singulars(q: string): string[] {
  const out = [q], cut = (n: number, add = '') => { if (q.length - n > 2) out.push(q.slice(0, -n) + add); };
  if (/ies$/.test(q)) cut(3, 'y');
  if (/(ves)$/.test(q)) cut(3, 'f');
  if (/(s|x|ch|sh|o)es$/.test(q)) cut(2);
  if (/[^s]s$/.test(q)) cut(1);
  return out;
}
