export default function OperationalPageHeader({ title, actions }) {
  return (
    <header className="qs-header">
      <h1 className="qs-title">{title}</h1>
      {actions && <div className="qs-actions">{actions}</div>}
    </header>
  );
}
