Pod::Spec.new do |s|
  s.name = 'NumisPhotoProof'
  s.version = '0.1.0'
  s.summary = 'Isolated photographic segmentation evaluation; not production integration'
  s.description = 'On-device Apple Vision and ONNX mask evaluation using unchanged photographic evidence.'
  s.author = 'SWISH'
  s.homepage = 'https://www.onspace.ai'
  s.license = { :type => 'Proprietary' }
  s.platforms = { :ios => '17.0' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  # Apple Vision is independent of the external ONNX binary distribution.
  s.dependency 'onnxruntime-objc', '1.23.0' if ENV['NUMIS_IOS_ONNX'] == '1'
  s.frameworks = 'Vision', 'CoreImage', 'ImageIO', 'Accelerate'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.resource_bundles = { 'NumisPhotoProofAssets' => ['Resources/*'] } if ENV['NUMIS_IOS_ONNX'] == '1'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_VERSION' => '5.0' }
end
