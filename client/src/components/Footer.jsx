const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 py-6 px-6">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex flex-col items-center md:items-start gap-2">
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
              © {currentYear} DosaClick
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Standalone dashboard demo
            </p>
          </div>
          <div className="flex items-center gap-6">
            <div className="w-px h-8 bg-gray-300 dark:bg-gray-600"></div>
            <div className="text-xs text-gray-400 dark:text-gray-500">
              <span className="font-semibold">Version</span> 0.1.0
            </div>
          </div>
        </div>
        <div className="mt-6 pt-6 border-t border-gray-100 dark:border-gray-800">
          <p className="text-xs text-gray-400 dark:text-gray-500 text-center">
            All rights reserved. Built with React and Tailwind CSS.
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
