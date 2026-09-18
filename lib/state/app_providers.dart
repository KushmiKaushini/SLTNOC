import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:sltnoc/escalations/fault_count_service.dart';
import 'package:sltnoc/escalations/manual_escalation_queue.dart';
import 'package:sltnoc/shared_state.dart' as legacy_shared_state;

// ============================================================================
// FAULT COUNT STATE & NOTIFIER
// ============================================================================

@immutable
class FaultCountState {
  final int count;
  final bool isLoading;
  final DateTime? lastUpdated;

  const FaultCountState({
    this.count = 0,
    this.isLoading = false,
    this.lastUpdated,
  });

  FaultCountState copyWith({
    int? count,
    bool? isLoading,
    DateTime? lastUpdated,
  }) {
    return FaultCountState(
      count: count ?? this.count,
      isLoading: isLoading ?? this.isLoading,
      lastUpdated: lastUpdated ?? this.lastUpdated,
    );
  }
}

class FaultCountNotifier extends Notifier<FaultCountState> {
  Timer? _pollingTimer;

  @override
  FaultCountState build() {
    ref.onDispose(() {
      _pollingTimer?.cancel();
    });

    // Start single centralized periodic polling timer (60s)
    _startPolling();
    // Initial async refresh
    Future.microtask(() => refresh());

    return const FaultCountState(isLoading: true);
  }

  void _startPolling() {
    _pollingTimer?.cancel();
    _pollingTimer = Timer.periodic(const Duration(minutes: 1), (_) {
      refresh();
    });
  }

  Future<int> refresh() async {
    state = state.copyWith(isLoading: true);
    try {
      final count = await FaultCountService.fetchFaultCount();
      state = state.copyWith(
        count: count,
        isLoading: false,
        lastUpdated: DateTime.now(),
      );
      return count;
    } catch (e) {
      if (kDebugMode) {
        debugPrint('FaultCountNotifier refresh error: $e');
      }
      state = state.copyWith(isLoading: false);
      return state.count;
    }
  }
}

final faultCountProvider =
    NotifierProvider<FaultCountNotifier, FaultCountState>(() {
  return FaultCountNotifier();
});

// ============================================================================
// ESCALATION QUEUE STATE & NOTIFIER
// ============================================================================

@immutable
class EscalationQueueState {
  final int pendingCount;
  final bool isProcessing;
  final int lastProcessedCount;

  const EscalationQueueState({
    this.pendingCount = 0,
    this.isProcessing = false,
    this.lastProcessedCount = 0,
  });

  EscalationQueueState copyWith({
    int? pendingCount,
    bool? isProcessing,
    int? lastProcessedCount,
  }) {
    return EscalationQueueState(
      pendingCount: pendingCount ?? this.pendingCount,
      isProcessing: isProcessing ?? this.isProcessing,
      lastProcessedCount: lastProcessedCount ?? this.lastProcessedCount,
    );
  }
}

class EscalationQueueNotifier extends Notifier<EscalationQueueState> {
  Timer? _queueTimer;

  @override
  EscalationQueueState build() {
    ref.onDispose(() {
      _queueTimer?.cancel();
    });

    _startQueueTimer();
    Future.microtask(() => updatePendingCount());

    return const EscalationQueueState();
  }

  void _startQueueTimer() {
    _queueTimer?.cancel();
    _queueTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      processQueue();
    });
  }

  Future<void> updatePendingCount() async {
    try {
      final count = await ManualEscalationQueue().pendingCount();
      state = state.copyWith(pendingCount: count);
    } catch (e) {
      if (kDebugMode) {
        debugPrint('Error getting pending escalation queue count: $e');
      }
    }
  }

  Future<int> processQueue() async {
    if (state.isProcessing) return 0;
    state = state.copyWith(isProcessing: true);
    try {
      final sent = await ManualEscalationQueue().processQueue();
      final pending = await ManualEscalationQueue().pendingCount();
      state = state.copyWith(
        isProcessing: false,
        pendingCount: pending,
        lastProcessedCount: sent,
      );
      if (kDebugMode && sent > 0) {
        debugPrint('EscalationQueueNotifier: processed $sent escalations');
      }
      return sent;
    } catch (e) {
      if (kDebugMode) {
        debugPrint('EscalationQueueNotifier error: $e');
      }
      state = state.copyWith(isProcessing: false);
      return 0;
    }
  }
}

final escalationQueueProvider =
    NotifierProvider<EscalationQueueNotifier, EscalationQueueState>(() {
  return EscalationQueueNotifier();
});

// ============================================================================
// CHAT SCREEN VISIBILITY PROVIDER
// ============================================================================

class ChatScreenVisibilityNotifier extends Notifier<bool> {
  @override
  bool build() {
    return legacy_shared_state.isChatScreenOpen.value;
  }

  void setOpen(bool isOpen) {
    state = isOpen;
    legacy_shared_state.isChatScreenOpen.value = isOpen;
  }
}

final chatScreenVisibilityProvider =
    NotifierProvider<ChatScreenVisibilityNotifier, bool>(() {
  return ChatScreenVisibilityNotifier();
});
