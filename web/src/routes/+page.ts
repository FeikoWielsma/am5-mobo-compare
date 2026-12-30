export async function load({ fetch, parent }: { fetch: any; parent: any }) {
  const { boards, buildMeta } = await parent();
  const [resFeatures, resStructure] = await Promise.all([
    fetch('/data/features.json'),
    fetch('/data/structure.json')
  ]);
  const features = await resFeatures.json();
  const structure = await resStructure.json();
  return { boards, meta: buildMeta, features, structure };
}

