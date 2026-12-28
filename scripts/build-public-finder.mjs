// A static export of the real public finder, without the learner-record backend.
// No database, network request, deployment, credentials, or synthetic records.
import {
  mkdir,
  readdir,
  readFile,
  writeFile,
  copyFile,
} from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import {
  publicDirectory,
  publicProgrammeReferences,
} from "../server/public-directory.js";
const root = new URL("../", import.meta.url);
export const publicAssetPaths = [
  "assets/css/app.css",
  "assets/css/wsu-theme.css",
  "assets/css/landing.css",
  "assets/css/public-directory.css",
  "assets/fonts/inter-latin-variable.woff2",
  "assets/fonts/OFL-Inter.txt",
  "assets/icons/lucide.min.js",
  "assets/icons/LICENSE",
  "assets/images/varsity-vault-mark.svg",
  "assets/images/campus-hero.jpg",
  "assets/images/campus-hero.webp",
  "assets/images/campus-hero-mobile.webp",
  "assets/js/public-directory.js",
  "assets/js/landing.js",
];
export async function buildPublicFinder(output) {
  const target = resolve(output);
  await mkdir(target, { recursive: true });
  if ((await readdir(target)).length)
    throw new Error(
      "Choose an empty output directory; existing files are not removed.",
    );
  const destination = async (relative) => {
    const path = resolve(target, relative);
    await mkdir(dirname(path), { recursive: true });
    return path;
  };
  for (const relative of publicAssetPaths)
    await copyFile(
      fileURLToPath(new URL("public/" + relative, root)),
      await destination(relative),
    );
  for (const page of ["index.html", "help.html"])
    await copyFile(
      fileURLToPath(new URL("templates/public-finder/" + page, root)),
      await destination(page),
    );
  let directory = await readFile(
    new URL("public/universities.html", root),
    "utf8",
  );
  const gate =
    /<!-- campus-workspace:begin -->[\s\S]*?<!-- campus-workspace:end -->/g;
  if ([...directory.matchAll(gate)].length !== 3)
    throw new Error(
      "Workspace section gates changed; verify the public export template",
    );
  directory = directory
    .replace(gate, "")
    .replace(
      '<body class="landing-page">',
      '<body class="landing-page" data-directory-data="static">',
    )
    .replace(
      /You can still sign in or\s+use the help centre\./,
      "You can still use the help centre.",
    );
  if (
    /\/login\.html|\/learner\/|\/teacher\/|\/admin\/|\/representative\/|\/api\//.test(
      directory,
    )
  )
    throw new Error("Account route must not appear in public-only export");
  await writeFile(await destination("universities.html"), directory);
  const universities = publicDirectory(),
    programmes = publicProgrammeReferences();
  await writeFile(
    await destination("data/universities.json"),
    JSON.stringify(universities),
  );
  await writeFile(
    await destination("data/programmes.json"),
    JSON.stringify(programmes),
  );
  // Static-host headers; deployments must honor equivalent headers.
  await writeFile(
    await destination("_headers"),
    `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/assets/*
  Cache-Control: public, max-age=300, must-revalidate
/data/*
  Cache-Control: public, max-age=300, must-revalidate
`,
  );
  return {
    output: target,
    universities: universities.count,
    programmeReferences: programmes.count,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  console.log(
    await buildPublicFinder(
      process.argv[2] || fileURLToPath(new URL("dist-public/", root)),
    ),
  );
