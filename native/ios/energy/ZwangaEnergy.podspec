Pod::Spec.new do |s|
  s.name = 'ZwangaEnergy'
  s.version = '1.0.0'
  s.summary = 'Local thermal and low-power state for optional Zwanga work.'
  s.homepage = 'https://zwanga.cd'
  s.license = { :type => 'Proprietary' }
  s.author = 'Zwanga'
  s.source = { :git => 'https://zwanga.cd/unused-local-pod.git', :tag => s.version.to_s }
  s.platform = :ios, '15.1'
  s.source_files = 'ZwangaEnergy.m'
  s.requires_arc = true
  s.dependency 'React-Core'
end
