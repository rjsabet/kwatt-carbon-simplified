/**
 * Loads a starter template by ID from the public/starters directory.
 * @param {string} starterId - The ID of the starter to load (e.g., "landing_website")
 * @returns {Promise<Array<{path: string, content: string}>>} - Array of file objects
 */
export async function loadStarter(starterId) {
    try {
        // 1. Fetch the selector map to verify existence and get path (if different from ID)
        const mapRes = await fetch('/starters/selector_map.json');
        if (!mapRes.ok) throw new Error('Failed to load starter map');

        const map = await mapRes.json();
        const starterDef = map.find(s => s.id === starterId);

        if (!starterDef) {
            throw new Error(`Starter template '${starterId}' not found.`);
        }

        const starterPath = starterDef.path; // e.g., "landing_website"

        // 2. Fetch the manifest for this starter
        const manifestRes = await fetch(`/starters/${starterPath}/manifest.json`);
        if (!manifestRes.ok) throw new Error(`Manifest not found for starter: ${starterId}`);

        const fileList = await manifestRes.json();

        // 3. Fetch all files in the manifest
        const filePromises = fileList.map(async (filePath) => {
            const res = await fetch(`/starters/${starterPath}/${filePath}`);
            if (!res.ok) {
                console.warn(`Failed to fetch file: ${filePath}`);
                return null;
            }
            const content = await res.text();

            // Normalize path to project root (add leading slash if missing)
            const projectPath = filePath.startsWith('/') ? filePath : `/${filePath}`;

            return {
                path: projectPath,
                content: content
            };
        });

        const files = (await Promise.all(filePromises)).filter(Boolean);

        return files;

    } catch (err) {
        console.error("Error loading starter:", err);
        throw err;
    }
}
