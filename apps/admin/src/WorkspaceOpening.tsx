import "./workspace-opening.css";

// Root loading only; never replaces protected error/recovery content or BrandOpening.
export function WorkspaceOpening() {
  return <div className="admin-workspace-opening" role="status" aria-label="Загрузка"><span className="mz-spinner" aria-hidden="true" /></div>;
}
