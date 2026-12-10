import AppPageShell from "./AppPageShell";
import GpaWhatIfPanel from "./GpaWhatIfPanel";
import "./academicHistory.css";

// Extra feature: GPA what-if simulator for any signed-in student. Advising
// students also reach it from their academic history page.
export default function GpaWhatIfPage() {
  return (
    <AppPageShell
      eyebrow="Academic"
      title="GPA what-if"
      description="Plan your grades for this term and see whether you stay in, or reach, good academic standing."
    >
      <GpaWhatIfPanel />
    </AppPageShell>
  );
}
