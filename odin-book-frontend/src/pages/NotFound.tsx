import { Link } from "react-router-dom";
import { Home } from "lucide-react";
import useTitle from "../hooks/useTitle";

export default function NotFound() {
  useTitle("Not found / Odin Book");
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-black p-4 text-gray-100">
      <h1 className="mb-4 text-6xl font-bold">404</h1>
      <p className="mb-8 text-2xl">Oops! Page not found</p>
      <div className="mb-8 max-w-md text-center">
        <p className="text-gray-secondary">
          The page you are looking for might have been removed, had its name
          changed, or is temporarily unavailable.
        </p>
      </div>
      <Link
        to="/home"
        className="flex items-center rounded-full bg-btn-blue px-5 py-2 text-white transition duration-200 hover:bg-btn-blue/90"
      >
        <Home className="mr-2" size={18} />
        Go back home
      </Link>
    </main>
  );
}
