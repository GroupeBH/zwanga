#import <Foundation/Foundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

@interface ZwangaEnergy : RCTEventEmitter <RCTBridgeModule>
@property (atomic, assign) BOOL observing;
@end

@implementation ZwangaEnergy

RCT_EXPORT_MODULE(ZwangaEnergy)

+ (BOOL)requiresMainQueueSetup { return NO; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }
- (NSArray<NSString *> *)supportedEvents { return @[@"energyStateChanged"]; }

- (NSDictionary *)snapshot
{
  NSProcessInfo *info = NSProcessInfo.processInfo;
  NSString *thermal = @"unknown";
  switch (info.thermalState) {
    case NSProcessInfoThermalStateNominal: thermal = @"nominal"; break;
    case NSProcessInfoThermalStateFair: thermal = @"fair"; break;
    case NSProcessInfoThermalStateSerious: thermal = @"serious"; break;
    case NSProcessInfoThermalStateCritical: thermal = @"critical"; break;
    default: break;
  }
  return @{@"thermal": thermal, @"lowPower": @(info.lowPowerModeEnabled)};
}

RCT_REMAP_METHOD(getState, getStateWithResolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  resolve([self snapshot]);
}

- (void)startObserving
{
  // Apple requires reading thermalState before registering its notification.
  [self snapshot];
  self.observing = YES;
  NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
  [center addObserver:self selector:@selector(stateChanged:) name:NSProcessInfoThermalStateDidChangeNotification object:nil];
  [center addObserver:self selector:@selector(stateChanged:) name:NSProcessInfoPowerStateDidChangeNotification object:nil];
  [self stateChanged:nil];
}

- (void)stateChanged:(NSNotification *)notification
{
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.observing) [self sendEventWithName:@"energyStateChanged" body:[self snapshot]];
  });
}

- (void)stopObserving
{
  self.observing = NO;
  [NSNotificationCenter.defaultCenter removeObserver:self];
}

- (void)invalidate
{
  [self stopObserving];
  [super invalidate];
}

- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; }
@end
