import { clearDemo, seedDemo } from "../src/lib/demoMode";

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--clear" && arg !== "--force") || (args.includes("--clear") && args.includes("--force"))) {
    throw new Error("Usage: npm run seed:demo [-- --force | --clear]");
  }

  if (args.includes("--clear")) {
    const result = clearDemo();
    console.info(`Removed ${result.jobsRemoved} demo jobs${result.profileRemoved ? " and the demo profile" : "; kept the edited profile"}.`);
    return;
  }

  const result = await seedDemo({ force: args.includes("--force") });
  console.info(`Seeded ${result.jobs} fictional jobs and demo walkthrough data.`);
  if (result.backupPath) console.info(`Previous local data was backed up to ${result.backupPath}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not seed demo data.");
  process.exitCode = 1;
});
