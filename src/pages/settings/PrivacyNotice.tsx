import { CloudOff, Database, HardDriveDownload, ShieldCheck, UserCheck, WifiOff } from 'lucide-react';
import { Card } from '../../components/ui';

export function PrivacyNotice() {
  const items = [
    {
      icon: Database,
      title: 'Stored only on this computer',
      text: 'All records are saved in your web browser\'s local storage on this computer. There is no account, cloud service or remote database.',
    },
    {
      icon: WifiOff,
      title: 'No internet connection used',
      text: 'The application makes no network requests. It contains no analytics, advertising, tracking scripts or third-party services, and it works fully offline.',
    },
    {
      icon: CloudOff,
      title: 'Nothing is transmitted',
      text: 'Student information is never sent over the internet by this application. Backups and CSV files are saved only where you choose to save them.',
    },
    {
      icon: HardDriveDownload,
      title: 'You are responsible for backups',
      text: 'Clearing browser data, resetting the browser profile or replacing the computer can erase stored records. Download backups regularly and store them securely.',
    },
    {
      icon: UserCheck,
      title: 'Collect only what you need',
      text: 'Only a first name and grade are required; you can use initials or a code. Avoid entering sensitive details (such as medical, disability, family or disciplinary information) in names or notes.',
    },
    {
      icon: ShieldCheck,
      title: 'Follow your school\'s policies',
      text: 'This application does not claim FERPA certification or automatic compliance with any privacy law. Before using it with student information, follow your school or district\'s data-handling and software-approval policies. Protect your computer with a password, and store backup files only in approved locations.',
    },
  ];
  return (
    <Card title="Privacy notice" description="How Small Group Rotation Manager handles information.">
      <div className="grid gap-5 md:grid-cols-2">
        {items.map((it) => (
          <div key={it.title} className="flex gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sage-soft text-sage-ink">
              <it.icon size={16} aria-hidden />
            </span>
            <div>
              <p className="font-medium text-heading">{it.title}</p>
              <p className="mt-0.5 text-[13.5px] text-soft">{it.text}</p>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-6 border-t border-line pt-4 text-[12.5px] text-muted">
        Shared computers: anyone who can use this browser profile on this computer can open the application and see its records. Use a personal, password-protected account.
      </p>
    </Card>
  );
}
