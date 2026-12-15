import { notFound } from "next/navigation";
import ResumeBuilder from "./ResumeBuilder";
import { getJob } from "@/lib/jobsQuery";
import { getProfile } from "@/lib/profile";

export default async function TailoredResumePage({ params }: { params: Promise<{ uuid: string }> }) {
  const { uuid } = await params;
  const job = getJob(uuid);
  if (!job) notFound();
  const profile = getProfile();

  if (!profile) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-10">
        <h1 className="text-3xl font-bold">Tailored resume</h1>
        <p className="mt-3">Create a profile before building a tailored resume.</p>
        <a className="mt-4 inline-block rounded-md bg-primary px-4 py-2 font-semibold text-on-primary" href="/profile">Build profile</a>
      </main>
    );
  }

  return <ResumeBuilder uuid={uuid} targetTitle={job.title} profile={profile} />;
}
