import PropTypes from 'prop-types';

const LoadingSpinner = ({ message = "Loading...", fullScreen = true }) => {
  const containerClasses = fullScreen 
    ? "flex justify-center items-center h-screen" 
    : "flex justify-center items-center";

  return (
    <div className={containerClasses}>
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      <p className="ml-3 text-lg">{message}</p>
    </div>
  );
};

LoadingSpinner.propTypes = {
  message: PropTypes.string,
  fullScreen: PropTypes.bool
};

export default LoadingSpinner;
