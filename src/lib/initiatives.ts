import { getCollection } from "astro:content";
import type { Initiative } from "@/collections/initiatives/config";
import { downloadAndOptimizeImage } from "@/utils/images";
import { toRows, countryCoords, countryLabel, type Row } from "@/lib/normalize";
import type { Lang } from "@/i18n/ui";
import { logoCover } from "@/lib/covers";
import type { MapPoint } from "@/components/InitiativesMap.astro";

/**
 * Retrieves initiatives from the NocoDB-backed Astro content collection,
 * filtered by language.
 * @param language Target language, defaults to "fr"
 * @returns Array of initiative data objects matching the language
 */
export async function getInitiatives(
  language: string = "fr",
): Promise<Initiative[]> {
  try {
    const allEntries = await getCollection("initiatives");

    // Télécharge les logos manquants. Le champ `logo` est calculé par le
    // loader AVANT ce téléchargement : pour une initiative fraîchement ajoutée
    // sur NocoDB il vaut donc « Vide ». On le recalcule une fois l'image
    // présente, sinon le logo n'apparaît qu'au build suivant.
    const withLogos = await Promise.all(
      (allEntries as any[]).map(async (entry) => {
        const data = entry.data as Initiative;
        const local = data.logoUrl
          ? await downloadAndOptimizeImage(data.logoUrl, data.slug)
          : null;
        return local && local !== data.logo ? { ...data, logo: local } : data;
      }),
    );

    return withLogos.filter((data) => data.langue === language);
  } catch (error) {
    console.error("Error loading initiatives from collection:", error);
    return [];
  }
}

/**
 * Retrieves initiative details for generating static paths.
 * Returns data in the format expected by Astro's getStaticPaths().
 * @param language Target language, defaults to "fr"
 * @returns Array of { params: { slug }, props: { initiative } } objects
 */
export async function getInitiativeDetails(language: string = "fr") {
  const initiatives = await getInitiatives(language);

  if (!initiatives.length) {
    console.warn(`No initiatives found for language: ${language}`);
    return [];
  }

  // Update to use 'initiative' instead of 'product' for consistency
  return initiatives.map((initiative) => ({
    params: { slug: initiative.slug },
    props: { initiative },
  }));
}

/**
 * Normalized rows for charts, plus helpers shared by the home page and the
 * observatory.
 */
export async function getRows(language: Lang) {
  const rows = toRows(await getInitiatives(language), language);
  await Promise.all(rows.map(async (r) => (r.cover = await logoCover(r.logo))));
  return rows;
}

export function mapPoints(rows: Row[], language: Lang): MapPoint[] {
  const byCountry = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.country) continue;
    byCountry.set(r.country, [...(byCountry.get(r.country) ?? []), r]);
  }
  return [...byCountry].flatMap(([name, rs]) => {
    const coords = countryCoords(name);
    if (!coords) return [];
    return [
      {
        name,
        label: countryLabel(name, language),
        count: rs.length,
        coords,
        initiatives: rs.map((r) => ({ slug: r.slug, title: r.title })),
      },
    ];
  });
}

export function kpis(rows: Row[]) {
  const share = (f: (r: Row) => boolean | null) => {
    const answered = rows.filter((r) => f(r) !== null);
    return answered.length
      ? Math.round((answered.filter((r) => f(r)).length / answered.length) * 100)
      : 0;
  };
  return {
    initiatives: rows.length,
    countries: new Set(rows.map((r) => r.country).filter(Boolean)).size,
    partners: share((r) => r.partners),
    issues: share((r) => r.issues),
  };
}
