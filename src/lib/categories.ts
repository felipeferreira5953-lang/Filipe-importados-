import { arrayUnion, doc, getDoc, setDoc } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";

// A lista de categorias da loja fica no documento "settings/categories":
// a vitrine lê ela (1 leitura) e mostra todas as pílulas de categoria
// desde a abertura, sem precisar carregar o catálogo inteiro.
// Sem ela, só apareceriam as categorias dos 5 primeiros produtos.
export async function loadCategories(db: Firestore): Promise<string[]> {
  const snap = await getDoc(doc(db, "settings", "categories"));
  const list = snap.data()?.categories;
  return Array.isArray(list)
    ? list.filter((c): c is string => typeof c === "string")
    : [];
}

// Registra a categoria do produto na lista da vitrine (sem duplicar).
// Chamado ao salvar um produto no admin; se falhar, o produto já foi
// salvo mesmo assim — a lista só fica desatualizada.
export async function registerCategory(
  db: Firestore,
  category: string
): Promise<void> {
  const cat = category.trim();
  if (!cat) return;
  await setDoc(
    doc(db, "settings", "categories"),
    { categories: arrayUnion(cat) },
    { merge: true }
  );
}
