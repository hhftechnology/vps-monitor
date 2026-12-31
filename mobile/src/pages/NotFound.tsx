import { useLocation } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-background-subtle">
      <div className="text-center">
        <h1 className="mb-4 text-4xl font-bold">404</h1>
        <p className="mb-4 text-xl text-content-subtle">Oops! Page not found</p>
        <a href="/" className="text-action-primary-background underline hover:text-action-primary-background/90">
          Return to Home
        </a>
      </div>
    </div>
  );
};

export default NotFound;
