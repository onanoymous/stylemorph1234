// AdminScreen.js
import { collection, deleteDoc, doc, getDocs, orderBy, query, updateDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { db } from './firebaseConfig';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Admin emails — add your admin email(s) here
export const ADMIN_EMAILS = ['admin@stylemorph.com', 'test@admin.com', 'berniebebanco@gmail.com'];

export const isAdmin = (user) => user && ADMIN_EMAILS.includes(user.email?.trim().toLowerCase());

export const AdminScreen = ({ user, onBack }) => {
  const [users, setUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('users'); // 'users' | 'stats'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [showUserModal, setShowUserModal] = useState(false);
  const [stats, setStats] = useState({ totalUsers: 0, verifiedUsers: 0, totalDesigns: 0 });

  useEffect(() => {
    loadUsers();
  }, []);

  const loadUsers = async () => {
    setIsLoading(true);
    try {
      // --- MOCK DATA INSTEAD OF FIREBASE ---
      const mockUsers = [
        { id: '1', name: 'Bernie Bebanco', email: 'berniebebanco@gmail.com', emailVerified: true, createdAt: (new Date(Date.now() - 86400000 * 2)).toISOString(), designs: [{}, {}, {}] },
        { id: '2', name: 'John Doe', email: 'john@example.com', emailVerified: true, createdAt: (new Date(Date.now() - 86400000 * 5)).toISOString(), designs: [{}] },
        { id: '3', name: 'Jane Smith', email: 'jane@test.com', emailVerified: false, createdAt: (new Date(Date.now() - 86400000 * 10)).toISOString(), designs: [{}, {}] },
        { id: '4', name: 'Test Account', email: 'test_user12@mock.com', emailVerified: false, createdAt: (new Date(Date.now() - 86400000 * 12)).toISOString(), designs: [] },
        { id: '5', name: 'Admin Morph', email: 'admin@stylemorph.com', emailVerified: true, createdAt: (new Date(Date.now() - 86400000 * 20)).toISOString(), designs: [{}, {}, {}, {}, {}] },
      ];
      
      // Simulate network delay
      await new Promise(resolve => setTimeout(resolve, 800));

      setUsers(mockUsers);

      // Compute stats
      const totalDesigns = mockUsers.reduce((sum, u) => sum + (u.designs?.length || 0), 0);
      const verifiedUsers = mockUsers.filter(u => u.emailVerified).length;
      setStats({ totalUsers: mockUsers.length, verifiedUsers, totalDesigns });
    } catch (error) {
      Alert.alert('Error', 'Failed to load fake users: ' + error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteUser = async (userId, userEmail) => {
    Alert.alert(
      'Delete Fake User',
      `Are you sure you want to delete the simulated account record for ${userEmail}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            // Simulated Delete
            setUsers(prev => prev.filter(u => u.id !== userId));
            setShowUserModal(false);
            Alert.alert('Done', 'Fake user record deleted.');
          },
        },
      ]
    );
  };

  const handleToggleVerified = async (userId, currentValue) => {
    // Simulated Update
    setUsers(prev =>
      prev.map(u => (u.id === userId ? { ...u, emailVerified: !currentValue } : u))
    );
    if (selectedUser?.id === userId) {
      setSelectedUser(prev => ({ ...prev, emailVerified: !currentValue }));
    }
  };

  const filteredUsers = users.filter(u =>
    searchQuery.trim() === '' ||
    u.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.email?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const formatDate = (iso) => {
    if (!iso) return 'N/A';
    try {
      return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch { return 'N/A'; }
  };

  return (
    <SafeAreaView style={adminStyles.container}>
      {/* Header */}
      <View style={adminStyles.header}>
        <TouchableOpacity onPress={onBack} style={adminStyles.backBtn}>
          <Text style={adminStyles.backBtnText}>← Back</Text>
        </TouchableOpacity>
        <View>
          <Text style={adminStyles.headerTitle}>⚙️ Admin Dashboard</Text>
          <Text style={adminStyles.headerSub}>StyleMorph Management</Text>
        </View>
        <TouchableOpacity onPress={loadUsers} style={adminStyles.refreshBtn}>
          <Text style={adminStyles.refreshBtnText}>↺</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={adminStyles.tabBar}>
        {['users', 'stats'].map(tab => (
          <TouchableOpacity
            key={tab}
            onPress={() => setActiveTab(tab)}
            style={[adminStyles.tab, activeTab === tab && adminStyles.tabActive]}
          >
            <Text style={[adminStyles.tabText, activeTab === tab && adminStyles.tabTextActive]}>
              {tab === 'users' ? '👥 Users' : '📊 Statistics'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {isLoading ? (
        <View style={adminStyles.loaderContainer}>
          <ActivityIndicator size="large" color="#6C63FF" />
          <Text style={adminStyles.loaderText}>Loading data...</Text>
        </View>
      ) : activeTab === 'stats' ? (
        <ScrollView style={adminStyles.content}>
          {/* Stats Cards */}
          <Text style={adminStyles.sectionTitle}>Overview</Text>
          <View style={adminStyles.statsGrid}>
            <View style={[adminStyles.statCard, { borderColor: '#6C63FF' }]}>
              <Text style={adminStyles.statNumber}>{stats.totalUsers}</Text>
              <Text style={adminStyles.statLabel}>Total Users</Text>
            </View>
            <View style={[adminStyles.statCard, { borderColor: '#00C9A7' }]}>
              <Text style={[adminStyles.statNumber, { color: '#00C9A7' }]}>{stats.verifiedUsers}</Text>
              <Text style={adminStyles.statLabel}>Verified</Text>
            </View>
            <View style={[adminStyles.statCard, { borderColor: '#FF6B6B' }]}>
              <Text style={[adminStyles.statNumber, { color: '#FF6B6B' }]}>
                {stats.totalUsers - stats.verifiedUsers}
              </Text>
              <Text style={adminStyles.statLabel}>Unverified</Text>
            </View>
            <View style={[adminStyles.statCard, { borderColor: '#FFD93D' }]}>
              <Text style={[adminStyles.statNumber, { color: '#FFD93D' }]}>{stats.totalDesigns}</Text>
              <Text style={adminStyles.statLabel}>Total Designs</Text>
            </View>
          </View>

          <Text style={adminStyles.sectionTitle}>Recent Signups</Text>
          {users.slice(0, 5).map(u => (
            <View key={u.id} style={adminStyles.recentItem}>
              <View style={adminStyles.avatarCircle}>
                <Text style={adminStyles.avatarText}>{(u.name || u.email || '?')[0].toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={adminStyles.recentName}>{u.name || 'Unknown'}</Text>
                <Text style={adminStyles.recentEmail}>{u.email}</Text>
              </View>
              <Text style={adminStyles.recentDate}>{formatDate(u.createdAt)}</Text>
            </View>
          ))}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          {/* Search */}
          <View style={adminStyles.searchContainer}>
            <TextInput
              style={adminStyles.searchInput}
              placeholder="Search by name or email..."
              placeholderTextColor="#666"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          <Text style={adminStyles.userCount}>{filteredUsers.length} user(s) found</Text>

          <ScrollView style={adminStyles.content}>
            {filteredUsers.map(u => (
              <TouchableOpacity
                key={u.id}
                style={adminStyles.userCard}
                onPress={() => { setSelectedUser(u); setShowUserModal(true); }}
              >
                <View style={adminStyles.avatarCircle}>
                  <Text style={adminStyles.avatarText}>{(u.name || u.email || '?')[0].toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={adminStyles.userName}>{u.name || 'No name'}</Text>
                  <Text style={adminStyles.userEmail}>{u.email}</Text>
                  <Text style={adminStyles.userDate}>Joined: {formatDate(u.createdAt)}</Text>
                </View>
                <View style={adminStyles.statusBadge(u.emailVerified)}>
                  <Text style={adminStyles.statusBadgeText}>{u.emailVerified ? '✓ Verified' : '✗ Unverified'}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* User Detail Modal */}
      <Modal visible={showUserModal} transparent animationType="slide" onRequestClose={() => setShowUserModal(false)}>
        <View style={adminStyles.modalOverlay}>
          <View style={adminStyles.modalCard}>
            <View style={adminStyles.modalHeader}>
              <Text style={adminStyles.modalTitle}>👤 User Profile</Text>
              <TouchableOpacity onPress={() => setShowUserModal(false)}>
                <Text style={adminStyles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>
            {selectedUser && (
              <ScrollView>
                <View style={adminStyles.modalAvatarContainer}>
                  <View style={adminStyles.modalAvatar}>
                    <Text style={adminStyles.modalAvatarText}>
                      {(selectedUser.name || selectedUser.email || '?')[0].toUpperCase()}
                    </Text>
                  </View>
                  <Text style={adminStyles.modalName}>{selectedUser.name || 'No name'}</Text>
                  <Text style={adminStyles.modalEmail}>{selectedUser.email}</Text>
                </View>

                <View style={adminStyles.modalInfoRow}>
                  <Text style={adminStyles.modalInfoLabel}>User ID</Text>
                  <Text style={adminStyles.modalInfoValue} numberOfLines={1}>{selectedUser.id}</Text>
                </View>
                <View style={adminStyles.modalInfoRow}>
                  <Text style={adminStyles.modalInfoLabel}>Joined</Text>
                  <Text style={adminStyles.modalInfoValue}>{formatDate(selectedUser.createdAt)}</Text>
                </View>
                <View style={adminStyles.modalInfoRow}>
                  <Text style={adminStyles.modalInfoLabel}>Designs</Text>
                  <Text style={adminStyles.modalInfoValue}>{selectedUser.designs?.length || 0}</Text>
                </View>
                <View style={adminStyles.modalInfoRow}>
                  <Text style={adminStyles.modalInfoLabel}>Email Status</Text>
                  <Text style={[adminStyles.modalInfoValue, { color: selectedUser.emailVerified ? '#00C9A7' : '#FF6B6B' }]}>
                    {selectedUser.emailVerified ? '✓ Verified' : '✗ Not Verified'}
                  </Text>
                </View>

                <View style={adminStyles.modalActions}>
                  <TouchableOpacity
                    style={[adminStyles.modalActionBtn, { backgroundColor: '#444' }]}
                    onPress={() => handleToggleVerified(selectedUser.id, selectedUser.emailVerified)}
                  >
                    <Text style={adminStyles.modalActionBtnText}>
                      {selectedUser.emailVerified ? '✗ Mark Unverified' : '✓ Mark Verified'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[adminStyles.modalActionBtn, { backgroundColor: '#FF6B6B22', borderWidth: 1, borderColor: '#FF6B6B' }]}
                    onPress={() => handleDeleteUser(selectedUser.id, selectedUser.email)}
                  >
                    <Text style={[adminStyles.modalActionBtnText, { color: '#FF6B6B' }]}>🗑 Delete Record</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const adminStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0D0D0D' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1E1E1E',
  },
  backBtn: { padding: 8, backgroundColor: '#1E1E1E', borderRadius: 8 },
  backBtnText: { color: '#6C63FF', fontWeight: 'bold' },
  headerTitle: { color: 'white', fontSize: 18, fontWeight: 'bold' },
  headerSub: { color: '#666', fontSize: 12 },
  refreshBtn: {
    padding: 8,
    backgroundColor: '#1E1E1E',
    borderRadius: 8,
    width: 36,
    alignItems: 'center',
  },
  refreshBtnText: { color: '#6C63FF', fontSize: 20, fontWeight: 'bold' },
  tabBar: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#1E1E1E' },
  tab: { flex: 1, paddingVertical: 14, alignItems: 'center' },
  tabActive: { borderBottomWidth: 2, borderBottomColor: '#6C63FF' },
  tabText: { color: '#666', fontWeight: '600' },
  tabTextActive: { color: '#6C63FF' },
  loaderContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loaderText: { color: '#666', marginTop: 12 },
  content: { flex: 1, paddingHorizontal: 16, paddingTop: 16 },
  sectionTitle: { color: '#999', fontSize: 12, fontWeight: '700', letterSpacing: 1, marginBottom: 12, textTransform: 'uppercase' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 24 },
  statCard: {
    flex: 1,
    minWidth: (SCREEN_WIDTH - 56) / 2,
    backgroundColor: '#1A1A1A',
    borderRadius: 12,
    padding: 16,
    borderLeftWidth: 3,
    alignItems: 'center',
  },
  statNumber: { color: '#6C63FF', fontSize: 32, fontWeight: 'bold' },
  statLabel: { color: '#999', fontSize: 12, marginTop: 4 },
  recentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1A1A1A',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    gap: 12,
  },
  recentName: { color: 'white', fontWeight: '600' },
  recentEmail: { color: '#666', fontSize: 12 },
  recentDate: { color: '#555', fontSize: 11 },
  searchContainer: { paddingHorizontal: 16, paddingVertical: 8 },
  searchInput: {
    backgroundColor: '#1A1A1A',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: 'white',
    borderWidth: 1,
    borderColor: '#2A2A2A',
  },
  userCount: { color: '#555', fontSize: 12, paddingHorizontal: 16, marginBottom: 8 },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1A1A1A',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#6C63FF33',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#6C63FF',
  },
  avatarText: { color: '#6C63FF', fontWeight: 'bold', fontSize: 18 },
  userName: { color: 'white', fontWeight: '600' },
  userEmail: { color: '#666', fontSize: 12 },
  userDate: { color: '#444', fontSize: 11, marginTop: 2 },
  statusBadge: (verified) => ({
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: verified ? '#00C9A722' : '#FF6B6B22',
    borderWidth: 1,
    borderColor: verified ? '#00C9A7' : '#FF6B6B',
  }),
  statusBadgeText: { color: 'white', fontSize: 10, fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: '#1A1A1A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    maxHeight: '80%',
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { color: 'white', fontSize: 18, fontWeight: 'bold' },
  modalClose: { color: '#666', fontSize: 20 },
  modalAvatarContainer: { alignItems: 'center', marginBottom: 20 },
  modalAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#6C63FF33',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#6C63FF',
    marginBottom: 12,
  },
  modalAvatarText: { color: '#6C63FF', fontWeight: 'bold', fontSize: 28 },
  modalName: { color: 'white', fontSize: 20, fontWeight: 'bold' },
  modalEmail: { color: '#666', fontSize: 14, marginTop: 4 },
  modalInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2A2A2A',
  },
  modalInfoLabel: { color: '#666', fontSize: 14 },
  modalInfoValue: { color: 'white', fontSize: 14, fontWeight: '500', maxWidth: '60%', textAlign: 'right' },
  modalActions: { marginTop: 20, gap: 10 },
  modalActionBtn: { padding: 14, borderRadius: 12, alignItems: 'center' },
  modalActionBtnText: { color: 'white', fontWeight: 'bold' },
});
