import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:sltnoc/state/app_providers.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('Riverpod App Providers Test', () {
    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
    });

    test('chatScreenVisibilityProvider updates state correctly', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      expect(container.read(chatScreenVisibilityProvider), isFalse);

      container.read(chatScreenVisibilityProvider.notifier).setOpen(true);
      expect(container.read(chatScreenVisibilityProvider), isTrue);

      container.read(chatScreenVisibilityProvider.notifier).setOpen(false);
      expect(container.read(chatScreenVisibilityProvider), isFalse);
    });

    test('escalationQueueProvider initializes and reports queue status', () async {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final state = container.read(escalationQueueProvider);
      expect(state.isProcessing, isFalse);
      expect(state.pendingCount, 0);

      await container.read(escalationQueueProvider.notifier).updatePendingCount();
      expect(container.read(escalationQueueProvider).pendingCount, 0);
    });

    test('faultCountProvider initializes with initial loading state', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final state = container.read(faultCountProvider);
      expect(state.count, 0);
      expect(state.isLoading, isTrue);
    });
  });
}
