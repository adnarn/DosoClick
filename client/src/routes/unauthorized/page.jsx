import { Link } from "react-router-dom";

const UnauthorizedPage = () => {
  return (
    <div className="flex h-full flex-col items-center justify-center">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-slate-900 dark:text-slate-50">403</h1>
        <h2 className="mt-4 text-2xl font-semibold text-slate-900 dark:text-slate-50">Unauthorized Access</h2>
        <p className="mt-2 text-slate-600 dark:text-slate-400">
          You do not have permission to access this page.
        </p>
        <Link 
          to="/" 
          className="mt-6 inline-block rounded-lg bg-blue-500 px-4 py-2 text-white hover:bg-blue-600 transition-colors"
        >
          Go back to dashboard
        </Link>
      </div>
    </div>
  );
};

export default UnauthorizedPage;
