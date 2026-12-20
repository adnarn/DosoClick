import { useState, useEffect } from 'react';
import { 
  FiDollarSign, 
  FiClock, 
  FiCheckCircle, 
  FiAlertCircle, 
  FiSearch, 
  FiFilter, 
  FiChevronLeft, 
  FiChevronRight,
  FiDownload,
  FiEye
} from 'react-icons/fi';
import { toast } from 'react-toastify';
import { useApi } from '../../contexts/ApiContext';
import LoadingSpinner from '../../components/LoadingSpinner';
import ConfirmModal from '../../components/ConfirmModal';
import ReasonModal from '../../components/ReasonModal';
import { formatNaira } from '@/utils/formatNaira';

const TransactionsPage = () => {
  const [transactions, setTransactions] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(10);
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedTransaction, setSelectedTransaction] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const [rowState, setRowState] = useState({});
  const [actionModal, setActionModal] = useState(null);

  const { get, put, loading: apiLoading } = useApi();

  useEffect(() => {
    const fetchTransactions = async () => {
      try {
        const response = await get('/superadmin/transactions');

        // Handle both array and paginated response
        const transactionsData = Array.isArray(response) 
          ? response 
          : response.transactions || [];
          
        setTransactions(transactionsData);
      } catch (error) {
        console.error('Error fetching transactions:', error);
        toast.error(error.message || 'Failed to load transaction requests');
      }
    };

    fetchTransactions();
  }, [get]);

  // Filter transactions based on search term and status
  const filteredTransactions = (Array.isArray(transactions) ? transactions : []).filter(transaction => {
    if (!transaction) return false;
    
    const searchLower = searchTerm.toLowerCase();
    const managerName = (transaction.manager?.username || '').toLowerCase();
    const managerEmail = (transaction.manager?.email || '').toLowerCase();
    const paymentId = (transaction.paymentId || '').toLowerCase();
    
    const matchesSearch = 
      managerName.includes(searchLower) ||
      managerEmail.includes(searchLower) ||
      paymentId.includes(searchLower);
    
    const matchesStatus = selectedStatus === 'all' || transaction.status === selectedStatus;
    
    return matchesSearch && matchesStatus;
  });

  // Get current transactions
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredTransactions.slice(indexOfFirstItem, indexOfLastItem);

  // Change page
  const paginate = (pageNumber) => setCurrentPage(pageNumber);

  const getRowState = (id) => rowState[id] || { loadingAction: null, error: '' };

  const actionLoading = Boolean(
    actionModal && getRowState(actionModal.transaction._id).loadingAction
  );

  // Approve transaction
  const openApproveModal = (transaction) => {
    if (getRowState(transaction._id).loadingAction) return;
    setActionModal({ type: 'approve', transaction });
  };

  // Reject transaction
  const openRejectModal = (transaction) => {
    if (getRowState(transaction._id).loadingAction) return;
    setActionModal({ type: 'reject', transaction });
  };

  const closeActionModal = () => {
    if (actionLoading) return;
    setActionModal(null);
  };

  const approveTransaction = async () => {
    if (!actionModal || actionModal.type !== 'approve') return;
    const id = actionModal.transaction._id;
    if (getRowState(id).loadingAction) return;

    setRowState(prev => ({
      ...prev,
      [id]: { loadingAction: 'approve', error: '' }
    }));

    try {
      // Approve the transaction
      const response = await put(`/superadmin/transactions/${id}/approve`);

      // Update the transaction in the local state
      setTransactions(prev => prev.map(tx =>
        tx._id === id ? { ...tx, ...response.transaction } : tx
      ));

      setRowState(prev => ({
        ...prev,
        [id]: { loadingAction: null, error: '' }
      }));
      toast.success('Transaction approved successfully');
      setShowDetails(false);
    } catch (error) {
      console.error('Error approving transaction:', error);
      const message = error.response?.data?.message || 'Failed to approve transaction';
      setRowState(prev => ({
        ...prev,
        [id]: { loadingAction: null, error: message }
      }));
      toast.error(message);
    } finally {
      setActionModal(null);
    }
  };

  const rejectTransaction = async (reason) => {
    if (!actionModal || actionModal.type !== 'reject') return;
    const id = actionModal.transaction._id;
    if (getRowState(id).loadingAction) return;

    setRowState(prev => ({
      ...prev,
      [id]: { loadingAction: 'reject', error: '' }
    }));

    try {
      // Reject the transaction with the required reason
      const response = await put(`/superadmin/transactions/${id}/reject`, {
        rejectionMessage: reason
      });

      // Update the transaction in the local state
      setTransactions(prev => prev.map(tx =>
        tx._id === id ? { ...tx, ...response.transaction } : tx
      ));

      setRowState(prev => ({
        ...prev,
        [id]: { loadingAction: null, error: '' }
      }));
      toast.success('Transaction rejected successfully');
      setShowDetails(false);
    } catch (error) {
      console.error('Error rejecting transaction:', error);
      const message = error.response?.data?.message || 'Failed to reject transaction';
      setRowState(prev => ({
        ...prev,
        [id]: { loadingAction: null, error: message }
      }));
      toast.error(message);
    } finally {
      setActionModal(null);
    }
  };

  // Format date
  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  // Format currency
  const formatAmount = (amount) =>
    formatNaira(amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Status badge component
  const StatusBadge = ({ status }) => {
    const statusConfig = {
      pending: {
        bg: 'bg-yellow-50 dark:bg-yellow-900/30',
        text: 'text-yellow-800 dark:text-yellow-200',
        icon: <FiClock className="h-4 w-4 mr-1" />
      },
      completed: {
        bg: 'bg-green-50 dark:bg-green-900/30',
        text: 'text-green-800 dark:text-green-200',
        icon: <FiCheckCircle className="h-4 w-4 mr-1" />
      },
      failed: {
        bg: 'bg-red-50 dark:bg-red-900/30',
        text: 'text-red-800 dark:text-red-200',
        icon: <FiAlertCircle className="h-4 w-4 mr-1" />
      }
    };

    const config = statusConfig[status] || statusConfig.pending;

    return (
      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${config.bg} ${config.text}`}>
        {config.icon}
        {status.charAt(0).toUpperCase() + status.slice(1)}
      </span>
    );
  };

  if (apiLoading && transactions.length === 0) {
    return <LoadingSpinner />;
  }

  return (
    <div className="p-6 bg-slate-50 dark:bg-slate-900 min-h-screen transition-colors">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-900 dark:text-slate-50">Transaction Requests</h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">Manage all transaction requests in one place</p>
          </div>
          <div className="mt-4 md:mt-0 w-full md:w-auto flex flex-col sm:flex-row gap-3">
            <div className="relative w-full md:w-48">
              <select
                value={selectedStatus}
                onChange={(e) => {
                  setSelectedStatus(e.target.value);
                  setCurrentPage(1);
                }}
                className="block w-full pl-3 pr-10 py-2 text-base border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-slate-900 dark:text-slate-50"
              >
                <option value="all">All Status</option>
                <option value="pending">Pending</option>
                <option value="completed">Completed</option>
                <option value="failed">Failed</option>
              </select>
            </div>
            <div className="relative w-full md:w-64">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <FiSearch className="text-slate-400" />
              </div>
              <input
                type="text"
                className="block w-full pl-10 pr-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-slate-900 dark:text-slate-50 placeholder-slate-400 dark:placeholder-slate-500"
                placeholder="Search transactions..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm overflow-hidden transition-colors">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700">
              <thead className="bg-slate-50 dark:bg-slate-800">
                <tr>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    S/N
                  </th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Manager
                  </th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Amount
                  </th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Bank Details
                  </th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Date
                  </th>
                  <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Status
                  </th>
                  <th scope="col" className="px-6 py-3 text-right text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-slate-800 divide-y divide-slate-200 dark:divide-slate-700">
                {currentItems.length > 0 ? (
                  currentItems.map((transaction, index) => (
                    <tr key={transaction._id} className="hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-slate-900 dark:text-slate-100">
                        <div className="truncate max-w-[120px] sm:max-w-none">
                          {index + 1}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="flex-shrink-0 h-10 w-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                            <span className="text-blue-600 dark:text-blue-400 font-medium">
                              {transaction.performedBy?.username?.charAt(0).toUpperCase() || 'U'}
                            </span>
                          </div>
                          <div className="ml-4">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {transaction.performedBy?.username || 'N/A'}
                            </div>
                            <div className="text-sm text-slate-500 dark:text-slate-400">
                              {transaction.performedBy?.email || 'N/A'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-900 dark:text-slate-100 font-medium">
                        {formatAmount(transaction.amount)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-500 dark:text-slate-300">
                        {transaction.performedBy?.bankDetails?.bankName ? (
                          <div>
                            <div>{transaction.performedBy.bankDetails.bankName}</div>
                            <div className="text-xs text-slate-400 dark:text-slate-500">
                              {transaction.performedBy.bankDetails.accountNumber}
                            </div>
                          </div>
                        ) : 'N/A'}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-500 dark:text-slate-300">
                        {formatDate(transaction.createdAt)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <StatusBadge status={transaction.status} />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                        <div className="flex flex-col items-end">
                          <div className="flex justify-end space-x-2">
                            <button
                              onClick={() => {
                                setSelectedTransaction(transaction);
                                setShowDetails(true);
                              }}
                              className="text-blue-600 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300"
                              title="View Details"
                            >
                              <FiEye className="h-5 w-5" />
                            </button>
                            {transaction.status === 'pending' && (
                              <>
                                <button
                                  onClick={() => openApproveModal(transaction)}
                                  className="text-green-600 hover:text-green-900 dark:text-green-400 dark:hover:text-green-300 disabled:cursor-not-allowed disabled:opacity-50"
                                  title={getRowState(transaction._id).loadingAction === 'approve' ? 'Approving...' : 'Approve Transaction'}
                                  aria-label={`Approve transaction request ${transaction.paymentId || transaction._id}`}
                                  disabled={Boolean(getRowState(transaction._id).loadingAction)}
                                >
                                  {getRowState(transaction._id).loadingAction === 'approve' ? (
                                    <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
                                  ) : (
                                    <FiCheckCircle className="h-5 w-5" />
                                  )}
                                </button>
                                <button
                                  onClick={() => openRejectModal(transaction)}
                                  className="text-red-600 hover:text-red-900 dark:text-red-400 dark:hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-50"
                                  title={getRowState(transaction._id).loadingAction === 'reject' ? 'Rejecting...' : 'Reject Transaction'}
                                  aria-label={`Reject transaction request ${transaction.paymentId || transaction._id}`}
                                  disabled={Boolean(getRowState(transaction._id).loadingAction)}
                                >
                                  {getRowState(transaction._id).loadingAction === 'reject' ? (
                                    <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
                                  ) : (
                                    <FiAlertCircle className="h-5 w-5" />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                          {getRowState(transaction._id).error && (
                            <p
                              role="alert"
                              className="mt-1 max-w-[220px] whitespace-normal text-right text-xs font-medium text-red-600 dark:text-red-400"
                            >
                              {getRowState(transaction._id).error}
                            </p>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="7" className="px-6 py-4 text-center text-sm text-slate-500 dark:text-slate-400">
                      No transactions found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {filteredTransactions.length > itemsPerPage && (
            <div className="bg-white dark:bg-slate-800 px-4 py-3 flex items-center justify-between border-t border-slate-200 dark:border-slate-700 sm:px-6 transition-colors">
              <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    Showing <span className="font-medium">{indexOfFirstItem + 1}</span> to{' '}
                    <span className="font-medium">
                      {Math.min(indexOfLastItem, filteredTransactions.length)}
                    </span>{' '}
                    of <span className="font-medium">{filteredTransactions.length}</span> results
                  </p>
                </div>
                <div>
                  <nav className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px" aria-label="Pagination">
                    <button
                      onClick={() => currentPage > 1 && paginate(currentPage - 1)}
                      disabled={currentPage === 1}
                      className={`relative inline-flex items-center px-2 py-2 rounded-l-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm font-medium ${
                        currentPage === 1 ? 'text-slate-300 dark:text-slate-500 cursor-not-allowed' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                      } transition-colors`}
                    >
                      <span className="sr-only">Previous</span>
                      <FiChevronLeft className="h-5 w-5" />
                    </button>
                    {Array.from({ length: Math.ceil(filteredTransactions.length / itemsPerPage) }).map((_, index) => (
                      <button
                        key={index}
                        onClick={() => paginate(index + 1)}
                        className={`relative inline-flex items-center px-4 py-2 border text-sm font-medium ${
                          currentPage === index + 1
                            ? 'z-10 bg-blue-50 dark:bg-blue-900/30 border-blue-500 text-blue-600 dark:text-blue-400'
                            : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                        } transition-colors`}
                      >
                        {index + 1}
                      </button>
                    ))}
                    <button
                      onClick={() =>
                        currentPage < Math.ceil(filteredTransactions.length / itemsPerPage) &&
                        paginate(currentPage + 1)
                      }
                      disabled={currentPage === Math.ceil(filteredTransactions.length / itemsPerPage)}
                      className={`relative inline-flex items-center px-2 py-2 rounded-r-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm font-medium ${
                        currentPage === Math.ceil(filteredTransactions.length / itemsPerPage)
                          ? 'text-slate-300 dark:text-slate-500 cursor-not-allowed'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                      } transition-colors`}
                    >
                      <span className="sr-only">Next</span>
                      <FiChevronRight className="h-5 w-5" />
                    </button>
                  </nav>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transaction Details Modal */}
      {showDetails && selectedTransaction && (
        <div className="fixed inset-0 overflow-y-auto" aria-labelledby="modal-title" role="dialog" aria-modal="true">
          <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
            <div 
              className="fixed inset-0 bg-slate-500 bg-opacity-75 transition-opacity" 
              aria-hidden="true" 
              onClick={() => setShowDetails(false)}
            ></div>
            <span className="hidden sm:inline-block sm:align-middle sm:h-screen" aria-hidden="true">&#8203;</span>
            <div className="inline-block align-bottom bg-white dark:bg-slate-800 rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-2xl sm:w-full">
              <div className="bg-white dark:bg-slate-800 px-4 pt-5 pb-4 sm:p-6 sm:pb-4">
                <div className="sm:flex sm:items-start">
                  <div className="mx-auto flex-shrink-0 flex items-center justify-center h-12 w-12 rounded-full bg-blue-100 dark:bg-blue-900/30 sm:mx-0 sm:h-10 sm:w-10">
                    <FiDollarSign className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                  </div>
                  <div className="mt-3 text-center sm:mt-0 sm:ml-4 sm:text-left w-full">
                    <h3 className="text-lg leading-6 font-medium text-slate-900 dark:text-slate-100" id="modal-title">
                      Transaction Request Details
                    </h3>
                    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <p className="text-sm text-slate-500 dark:text-slate-400">Transaction ID:</p>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {selectedTransaction.paymentId || 'N/A'}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-slate-500 dark:text-slate-400">Date:</p>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {formatDate(selectedTransaction.createdAt)}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-slate-500 dark:text-slate-400">Amount:</p>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {formatAmount(selectedTransaction.amount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-slate-500 dark:text-slate-400">Status:</p>
                        <div className="mt-1">
                          <StatusBadge status={selectedTransaction.status} />
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <p className="text-sm text-slate-500 dark:text-slate-400">Manager:</p>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {selectedTransaction.performedBy?.username || 'N/A'}
                        </p>
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                          {selectedTransaction.performedBy?.email || ''}
                        </p>
                      </div>
                      <div className="sm:col-span-2">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mb-2">
                          Bank Details
                        </p>
                        <div className="bg-slate-50 dark:bg-slate-900/30 p-4 rounded-lg">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <p className="text-xs text-slate-500 dark:text-slate-400">Bank Name</p>
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {selectedTransaction.performedBy?.bankDetails?.bankName || 'N/A'}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">Account Number</p>
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {selectedTransaction.performedBy?.bankDetails?.accountNumber || 'N/A'}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">Account Name</p>
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {selectedTransaction.performedBy?.bankDetails?.accountName || 'N/A'}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                      {selectedTransaction.notes && (
                        <div className="sm:col-span-2">
                          <p className="text-sm text-slate-500 dark:text-slate-400">Notes:</p>
                          <p className="text-sm text-slate-900 dark:text-slate-100 mt-1">
                            {selectedTransaction.notes}
                          </p>
                        </div>
                      )}
                      {getRowState(selectedTransaction._id).error && (
                        <div className="sm:col-span-2">
                          <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
                            {getRowState(selectedTransaction._id).error}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-900/30 px-4 py-3 sm:px-6 sm:flex sm:flex-row-reverse">
                <button
                  type="button"
                  className="w-full inline-flex justify-center rounded-md border border-transparent shadow-sm px-4 py-2 bg-blue-600 text-base font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 sm:ml-3 sm:w-auto sm:text-sm"
                  onClick={() => setShowDetails(false)}
                >
                  Close
                </button>
                {selectedTransaction.status === 'pending' && (
                  <div className="mt-3 sm:mt-0 sm:mr-3 space-x-2">
                    <button
                      type="button"
                      className="w-full inline-flex justify-center rounded-md border border-transparent shadow-sm px-4 py-2 bg-green-600 text-base font-medium text-white hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500 sm:w-auto sm:text-sm"
                      onClick={() => openApproveModal(selectedTransaction)}
                      disabled={Boolean(getRowState(selectedTransaction._id).loadingAction)}
                    >
                      Approve Transaction
                    </button>
                    <button
                      type="button"
                      className="w-full inline-flex justify-center rounded-md border border-transparent shadow-sm px-4 py-2 bg-red-600 text-base font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500 sm:w-auto sm:text-sm"
                      onClick={() => openRejectModal(selectedTransaction)}
                      disabled={Boolean(getRowState(selectedTransaction._id).loadingAction)}
                    >
                      Reject Transaction
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Transaction action confirmation modals */}
      <ConfirmModal
        open={actionModal?.type === 'approve'}
        title="Approve transaction?"
        message={
          actionModal
            ? `Approve the transaction request for ${formatAmount(actionModal.transaction.amount)}? This only records the mock status in demo mode.`
            : ''
        }
        confirmLabel="Approve"
        loading={actionLoading}
        onConfirm={approveTransaction}
        onCancel={closeActionModal}
      />
      <ReasonModal
        open={actionModal?.type === 'reject'}
        title="Reject transaction"
        message={
          actionModal
            ? `Provide a reason for rejecting the transaction request for ${formatAmount(actionModal.transaction.amount)}.`
            : ''
        }
        reasonLabel="Rejection reason"
        placeholder="Explain why this transaction is being rejected"
        minLength={10}
        confirmLabel="Reject"
        loading={actionLoading}
        onConfirm={rejectTransaction}
        onCancel={closeActionModal}
      />
    </div>
  );
};

export default TransactionsPage;
