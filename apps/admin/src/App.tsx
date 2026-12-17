import { WorkspaceOpening } from "./WorkspaceOpening";
import { lazy, Suspense, useEffect } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import { useProductBrand } from "./config";
const Login = lazy(() => import("./session").then(module => ({default:module.Login})));
const Workspace = lazy(() => import("./AdminWorkspace"));
// A single data router enables supported POP/PUSH/REPLACE blocking.
// Keep the existing lazy workspace and descendant route tree.
const router = createBrowserRouter([
  {path:"/login", element:<Suspense fallback={<WorkspaceOpening />}><Login /></Suspense>},
  {path:"/invitation", element:<Suspense fallback={<WorkspaceOpening />}><Login invitation /></Suspense>},
  {path:"*", element:<Suspense fallback={<WorkspaceOpening />}><Workspace /></Suspense>},
]);

export function App() {
  const brand = useProductBrand();
  useEffect(() => { document.title = `Администрирование — ${brand}`; }, [brand]);
  return <RouterProvider router={router} />;
}
