// Called inside the importer's existing Photoshop modal scope.
async function placeColorManagedImage(target, file, descriptor) {
    const { app, action, constants } = photoshop;
    const storage = uxp.storage.localFileSystem;
    const srgb = "sRGB IEC61966-2.1";
    if (app.activeDocument?.id !== target.id) throw new Error("The target document changed before placement");
    async function place() {
        const [result] = await action.batchPlay([descriptor], { synchronousExecution: true });
        if (result?._obj === "error") throw new Error(result.message);
    }
    const destination = target.colorProfileType === constants.ColorProfileType.NONE
        ? null : target.colorProfileName;
    if (!destination || destination === srgb || !/\.(png|jpe?g|webp|avif|heic|heif|tiff?|bmp|gif)$/i.test(file.name)) {
        return place();
    }

    // Use a unique on-disk copy so opening the source cannot select a user's open document.
    const temp = await storage.getTemporaryFolder();
    const folder = await temp.createFolder("sdppp-icc-" + Date.now() + "-" + Math.random().toString(36).slice(2));
    let scratch;
    try {
        const copy = await file.copyTo(folder);
        scratch = await app.open(copy);
        if (!scratch) throw new Error("Photoshop could not open the incoming image");
        if (scratch.colorProfileType === constants.ColorProfileType.NONE && scratch.mode === constants.DocumentMode.RGB) {
            scratch.colorProfileName = srgb;
        }
        if (scratch.colorProfileName !== destination) {
            await scratch.convertProfile(destination, constants.Intent.RELATIVECOLORIMETRIC, true, false);
        }
        const psd = await folder.createFile(file.name.replace(/\.[^.]+$/, ".psd"));
        await scratch.saveAs.psd(psd, { embedColorProfile: true }, true);
        await scratch.closeWithoutSaving();
        scratch = null;
        app.activeDocument = target;
        descriptor.null._path = storage.createSessionToken(psd);
        await place();
    } finally {
        try {
            if (scratch) await scratch.closeWithoutSaving();
        } finally {
            app.activeDocument = target;
            try {
                for (const entry of await folder.getEntries()) await entry.delete();
                await folder.delete();
            } catch (error) {
                console.warn("[SD-PPP] Could not remove temporary ICC files", error);
            }
        }
    }
}
