import Workspace from '../trupeer/Workspace';
import '@fontsource-variable/manrope';
import '../trupeer/style.css';
export const metadata = {
  title: 'Inkframe | Markdown & screenshots',
  description: 'Write guides, annotate screenshots and export to PDF.',
};
export default function Page() {
  return <Workspace />;
}
