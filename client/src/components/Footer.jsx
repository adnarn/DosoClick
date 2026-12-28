const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-line px-4 py-6 text-xs text-muted sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p>© {currentYear} DosaClick. Standalone dashboard demo.</p>
        <p>Version 0.1.0</p>
      </div>
    </footer>
  );
};

export default Footer;
